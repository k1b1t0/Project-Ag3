const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const FETCH_CONNECTION_TIMEOUT_MS = 1000
const FETCH_DATA_TIMEOUT_MS = 15000
const MAX_RETRIES = 3
const STORAGE_MAX_RETRIES = 2
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

function applyTransformSchema(records, schema) {
    if (!Array.isArray(records)) records = [records]
    return records.map(record => {
        const transformed = {}
        for (const [internalKey, externalKey] of Object.entries(schema)) {
            if (externalKey in record) {
                transformed[internalKey] = record[externalKey]
            }
        }
        return transformed
    })
}

async function fetchFromSource(source_url, timeout_ms) {
    const response = await axios.get(source_url, { timeout: timeout_ms })
    return response.data
}

async function saveToStorage(storage_url, data) {
    const response = await axios.post(storage_url, data)
    return response.data
}

/**
 * @param {Object} job - { request_id, source_url, transform_schema, storage_url }
 * @returns {Promise<Object>} result - { request_id, isError, records_saved, output }
 */
async function fetchAndTransformData(job) {
    const { request_id, source_url, transform_schema, storage_url } = job
    let rawData = null

    // Bước 1: Fetch dữ liệu với retry và timeout tịnh tiến
    for (let i = 1; i <= MAX_RETRIES; i++) {
        const timeout = i < MAX_RETRIES ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS
        try {
            rawData = await fetchFromSource(source_url, timeout)
            break
        } catch (error) {
            if (axios.isAxiosError(error) && error.response) {
                const status = error.response.status
                if (status >= 400 && status < 500) {
                    return { request_id, isError: true, records_saved: 0,
                        output: `Source returned client error: HTTP ${status}` }
                }
            }
            if (i < MAX_RETRIES) await sleep(RETRY_DELAY_MS * i)
        }
    }

    if (rawData === null) {
        return { request_id, isError: true, records_saved: 0,
            output: 'Failed to fetch data after maximum retries' }
    }

    // Bước 2: Transform theo schema
    const transformed = applyTransformSchema(rawData, transform_schema)

    // Bước 3: Lưu vào storage với retry đơn giản
    for (let i = 1; i <= STORAGE_MAX_RETRIES; i++) {
        try {
            await saveToStorage(storage_url, transformed)
            return { request_id, isError: false,
                records_saved: transformed.length, output: 'Data synced successfully' }
        } catch (error) {
            if (i === STORAGE_MAX_RETRIES) {
                return { request_id, isError: true, records_saved: 0,
                    output: 'Failed to save transformed data to storage' }
            }
            await sleep(RETRY_DELAY_MS * i)
        }
    }
}

async function startWorker() {
    const connection = await aqmp.connect(RABBITMQ_URL)
    const channel = await connection.createChannel()
    await channel.assertQueue(QUEUE_NAME, { durable: true })
    channel.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return
        const job = JSON.parse(msg.content.toString())
        const result = await fetchAndTransformData(job)
        console.log('>>> Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    fetchAndTransformData, fetchFromSource, saveToStorage,
    applyTransformSchema, sleep,
    MAX_RETRIES, STORAGE_MAX_RETRIES, RETRY_DELAY_MS,
    FETCH_CONNECTION_TIMEOUT_MS, FETCH_DATA_TIMEOUT_MS
}

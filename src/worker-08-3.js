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

/**
 * @param {Object} job - { request_id, source_url, transform_schema, storage_url }
 * @returns {Promise<Object>} result - { request_id, isError, records_saved, output }
 */
async function fetchAndTransformData(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - Buoc 1: GET job.source_url de lay du lieu, retry tối đa 3 lan
    //     + Lan 1 va 2: timeout ket noi = 1s
    //     + Lan 3: timeout doc du lieu = 15s
    //     + Loi 4xx: abort, khong retry
    //     + Loi 5xx/network: retry voi sleep tang dan
    //   - Buoc 2: Transform data theo job.transform_schema
    //     + Schema la { internal_key: external_key }
    //     + Chi giu lai cac field co trong schema
    //   - Buoc 3: POST ket qua da transform len job.storage_url, retry toi da 2 lan
    //   - Tra ve: { request_id, isError, records_saved, output }
    //     + records_saved = so phan tu array da luu thanh cong
    // =================================================================

    // Thuc hien GET du lieu tu source_url voi retry va timeout
    let rawData;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            const timeout = attempt < 3 ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS;
            const response = await axios.get(job.source_url, { timeout });
            rawData = response.data;
            break; // thanh cong
        } catch (error) {
            // Neu loi client 4xx, khong retry
            if (error.response && error.response.status >= 400 && error.response.status < 500) {
                console.error('>> Loi client khi GET:', error.response.status);
                return { request_id: job.request_id, isError: true, records_saved: 0, output: `Client error ${error.response.status}` };
            }
            // Neu het so lan thu lai
            if (attempt >= MAX_RETRIES) {
                console.error('>> Loi khi GET sau max retries');
                return { request_id: job.request_id, isError: true, records_saved: 0, output: error.message };
            }
            // retry voi delay tang dan
            const delay = RETRY_DELAY_MS * attempt;
            console.warn(`>> Thu lai GET lan ${attempt}, doi ${delay}ms`);
            await sleep(delay);
        }
    }

    // Chuyen doi du lieu theo schema
    const schema = job.transform_schema || {};
    const transformed = Array.isArray(rawData) ? rawData.map(item => {
        const obj = {};
        for (const [internalKey, externalKey] of Object.entries(schema)) {
            if (externalKey in item) {
                obj[internalKey] = item[externalKey];
            }
        }
        return obj;
    }) : [];

    // POST ket qua len storage_url voi retry
    let postResult;
    for (let attempt = 1; attempt <= STORAGE_MAX_RETRIES; attempt++) {
        try {
            const response = await axios.post(job.storage_url, transformed, { timeout: FETCH_DATA_TIMEOUT_MS });
            postResult = response.data;
            break; // thanh cong
        } catch (error) {
            if (attempt >= STORAGE_MAX_RETRIES) {
                console.error('>> Loi khi POST du lieu:', error.message);
                return { request_id: job.request_id, isError: true, records_saved: 0, output: error.message };
            }
            const delay = RETRY_DELAY_MS * attempt;
            console.warn(`>> Thu lai POST lan ${attempt}, doi ${delay}ms`);
            await sleep(delay);
        }
    }

    // Tra ve ket qua
    return {
        request_id: job.request_id,
        isError: false,
        records_saved: transformed.length,
        output: postResult
    };

    // =================================================================
    // [PLACEHOLDER_END]
    // =================================================================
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
    fetchAndTransformData, sleep,
    MAX_RETRIES, STORAGE_MAX_RETRIES, RETRY_DELAY_MS,
    FETCH_CONNECTION_TIMEOUT_MS, FETCH_DATA_TIMEOUT_MS
}

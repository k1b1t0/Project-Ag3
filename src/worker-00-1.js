const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const CALLBACK_URL = process.env.CALLBACK_URL
const PISTON_URL = process.env.PISTON_URL

const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 2000
const AXIOS_CONNECTION_TIMEOUT_MS = 2000
const PISTON_EXECUTION_TIMEOUT_MS = 40000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function callPistonAPI(language, source_code, timeout_ms) {
    const payload = {
        language: language,
        version: '*',
        files: [{ content: source_code }],
        run_timeout: 10000,
        compile_timeout: 30000
    }
    const response = await axios.post(PISTON_URL, payload, { timeout: timeout_ms })
    return response.data
}

function buildErrorResult(room_id, message) {
    return { room_id, isError: true, output: message }
}

function buildSuccessResult(room_id, runData) {
    if (runData.status || runData.code !== 0) {
        return { room_id, isError: true, output: runData.message || runData.output || '' }
    }
    return { room_id, isError: false, output: runData.output || '' }
}

async function resultCallback(result) {
    if (!CALLBACK_URL || process.env.NODE_ENV === 'test') return

    for (let i = 1; i <= MAX_RETRIES; i++) {
        try {
            await axios.post(CALLBACK_URL, result)
            return
        } catch (err) {
            if (i === MAX_RETRIES) throw err
            await sleep(i * RETRY_DELAY_MS)
        }
    }
}

/**
 * @param {Object} submit - { room_id, language, source_code }
 * @returns {Promise<Object>} result - { room_id, isError, output }
 */
async function processSubmission(submit) {
    // Lần 1 và 2: kiểm tra kết nối nhanh (timeout 2s)
    for (let i = 1; i <= MAX_RETRIES - 1; i++) {
        try {
            const data = await callPistonAPI(submit.language, submit.source_code, AXIOS_CONNECTION_TIMEOUT_MS)
            return buildSuccessResult(submit.room_id, data.run)
        } catch (error) {
            if (axios.isAxiosError(error) && error.response) {
                const status = error.response.status
                if (status >= 400 && status < 500) {
                    // Lỗi 4xx: dừng ngay, không retry
                    const msg = (error.response.data && error.response.data.message)
                        ? error.response.data.message
                        : `Client error: ${status}`
                    return buildErrorResult(submit.room_id, msg)
                }
                // Lỗi 5xx: retry
            }
            // Lỗi mạng hoặc timeout: retry
            await sleep(RETRY_DELAY_MS * i)
        }
    }

    // Lần 3: timeout dài 40s để chờ code chạy xong
    try {
        const data = await callPistonAPI(submit.language, submit.source_code, PISTON_EXECUTION_TIMEOUT_MS)
        return buildSuccessResult(submit.room_id, data.run)
    } catch (error) {
        if (axios.isAxiosError(error) && error.response) {
            const status = error.response.status
            if (status >= 400 && status < 500) {
                const msg = (error.response.data && error.response.data.message)
                    ? error.response.data.message
                    : `Client error: ${status}`
                return buildErrorResult(submit.room_id, msg)
            }
        }
        return buildErrorResult(submit.room_id, 'Code execution service is unavailable. Please try again later.')
    }
}

async function startWorker() {
    const connection = await aqmp.connect(RABBITMQ_URL)
    const channel = await connection.createChannel()
    await channel.assertQueue(QUEUE_NAME, { durable: true })

    channel.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return
        const job = JSON.parse(msg.content.toString())
        const result = await processSubmission(job)
        try {
            await resultCallback(result)
        } catch (err) {
            console.log('>>> Callback error:', err.message)
        } finally {
            channel.ack(msg)
        }
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}

main()

module.exports = {
    processSubmission,
    callPistonAPI,
    resultCallback,
    sleep,
    MAX_RETRIES,
    RETRY_DELAY_MS,
    AXIOS_CONNECTION_TIMEOUT_MS,
    PISTON_EXECUTION_TIMEOUT_MS
}

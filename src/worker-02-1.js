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
    //================================================================
    // xu ly submit tu client, tra ve ket qua cho queue callback
    //================================================================
    const { room_id, language, source_code } = submit;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        // timeout khac nhau: 2 lan dau dung timeout ket noi, lan cuoi dung timeout thuc thi
        const timeout = attempt < MAX_RETRIES ? AXIOS_CONNECTION_TIMEOUT_MS : PISTON_EXECUTION_TIMEOUT_MS;
        try {
            const result = await callPistonAPI(language, source_code, timeout);
            // lay output raw string, khong json stringify
            let output = '';
            if (result && typeof result === 'object') {
                if (result.run && typeof result.run.output === 'string') {
                    output = result.run.output;
                } else if (result.output && typeof result.output === 'string') {
                    output = result.output;
                } else {
                    output = String(result);
                }
            } else {
                output = String(result);
            }
            return { room_id, isError: false, output };
        } catch (err) {
            const status = err.response && err.response.status;
            // loi 4xx: khong retry, tra ve ngay
            if (status && status >= 400 && status < 500) {
                return { room_id, isError: true, output: err.message };
            }
            // neu da thu cuoi cung, tra ve loi
            if (attempt === MAX_RETRIES) {
                return { room_id, isError: true, output: err.message };
            }
            // sleep tang dan giua cac lan retry
            await sleep(attempt * RETRY_DELAY_MS);
        }
    }
    // neu khong the xu ly duoc, tra ve loi mac dinh
    return { room_id, isError: true, output: 'Unknown error' };
}

async function startWorker() {
    const connection = await aqmp.connect(RABBITMQ_URL)
    const channel = await connection.createChannel()
    await channel.assertQueue(QUEUE_NAME, { durable: true })
    channel.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return
        const job = JSON.parse(msg.content.toString())
        const result = await processSubmission(job)
        try { await resultCallback(result) } catch (e) { console.log(e.message) } finally { channel.ack(msg) }
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    processSubmission, callPistonAPI, resultCallback, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, AXIOS_CONNECTION_TIMEOUT_MS, PISTON_EXECUTION_TIMEOUT_MS
}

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
    const { room_id, language, source_code } = submit;
    // lap thu lai toi MAX_RETRIES lan
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const timeout = attempt < MAX_RETRIES ? AXIOS_CONNECTION_TIMEOUT_MS : PISTON_EXECUTION_TIMEOUT_MS;
        try {
            // goi API piston
            const response = await callPistonAPI(language, source_code, timeout);
            // lay output duong dan thuc, su dung raw string
            const output = response?.run?.output ?? response?.output ?? '';
            console.log(`processSubmission: thanh cong lan thu ${attempt}`);
            return { room_id, isError: false, output };
        } catch (err) {
            // kiem tra loi client (4xx)
            if (err.response && err.response.status >= 400 && err.response.status < 500) {
                const output = err.response.data?.message ?? err.message;
                console.log(`processSubmission: loi client ${err.response.status} - khong retry`);
                return { room_id, isError: true, output };
            }
            // neu da vuot max retry, tra loi
            if (attempt === MAX_RETRIES) {
                const output = err.message;
                console.log(`processSubmission: loi sau ${attempt} lan thu lai - tra ve loi`);
                return { room_id, isError: true, output };
            }
            // sleep tang dan truoc lan retry tiep theo
            console.log(`processSubmission: loi ${err.message}, cho sleep ${attempt * RETRY_DELAY_MS}ms truoc lan retry ${attempt + 1}`);
            await sleep(attempt * RETRY_DELAY_MS);
        }
    }
    // khong bao gio den day, neu khong the, tra ve loi mac dinh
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

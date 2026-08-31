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
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - Su dung callPistonAPI(language, source_code, timeout_ms)
    //   - 2 lan dau dung timeout ket noi (2s), lan cuoi dung timeout thuc thi (40s)
    //   - Loi 4xx: dung ngay (fast abort), khong retry
    //   - Loi 5xx / network: tiep tuc retry
    //   - Sleep tang dan giua cac lan: delay = delay_mac_dinh * attempt
    //   - Output phai la raw string, KHONG JSON.stringify
    //   - Tra ve: { room_id, isError, output }
    // =================================================================

    const { room_id, language, source_code } = submit;
    // Thuc hien goi API piston voi retry va timeout
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const timeoutMs = attempt <= 2 ? AXIOS_CONNECTION_TIMEOUT_MS : PISTON_EXECUTION_TIMEOUT_MS;
        try {
            const response = await callPistonAPI(language, source_code, timeoutMs);
            // Lay output raw string tu ket qua
            const output = (response && response.run && (response.run.output || response.run.stdout)) || '';
            return { room_id, isError: false, output };
        } catch (err) {
            // Neu loi 4xx (client error) thi khong retry
            if (err.response && err.response.status >= 400 && err.response.status < 500) {
                return { room_id, isError: true, output: err.message };
            }
            // Neu la lan cuoi cung, tra ve loi
            if (attempt === MAX_RETRIES) {
                return { room_id, isError: true, output: err.message };
            }
            // Sleep tang dan giua cac lan retry
            await sleep(attempt * RETRY_DELAY_MS);
        }
    }
    // Neu khong co ket qua duoc tra ve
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

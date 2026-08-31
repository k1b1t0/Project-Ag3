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
    // xu ly submit: { room_id, language, source_code }
    const { room_id, language, source_code } = submit;
    // lap thu lai cho toi da MAX_RETRIES lan
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        // timeout: 2s cho cac lan dau, 40s cho lan cuoi
        const timeoutMs = attempt < MAX_RETRIES ? AXIOS_CONNECTION_TIMEOUT_MS : PISTON_EXECUTION_TIMEOUT_MS;
        try {
            const resp = await callPistonAPI(language, source_code, timeoutMs);
            // duong dan output tu response, dung raw string
            const output = resp?.run?.output ?? resp?.output ?? '';
            return { room_id, isError: false, output };
        } catch (err) {
            // kiem tra ma loi tu server (axios error)
            const status = err?.response?.status;
            // loi 4xx: khong retry, tra ve loi ngay
            if (status && status >= 400 && status < 500) {
                const msg = err?.message ?? 'Loi 4xx tu server';
                return { room_id, isError: true, output: msg };
            }
            // loi 5xx hoac loi mang: neu con lan thu lai, cho sleep, neu het thu lai tra ve loi
            if (attempt === MAX_RETRIES) {
                const msg = err?.message ?? 'Loi sau khi thu lai';
                return { room_id, isError: true, output: msg };
            }
            // tang delay: delay_mac_dinh * attempt
            await sleep(attempt * RETRY_DELAY_MS);
        }
    }
    // neu khong the den day, tra ve loi mac dinh
    return { room_id, isError: true, output: 'Khong the thuc hien' };
}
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

    // >>> AI CODE HERE <<<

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

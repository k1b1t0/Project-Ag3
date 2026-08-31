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
    // >>>>>--- bat dau xu ly submit ---<<<<
    // submit: { room_id, language, source_code }
    // Tra ve { room_id, isError, output }
    // Su dung callPistonAPI va retry logic
    let lastError = null
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        // Xac dinh thoi gian timeout: 2 lan dau su dung connection timeout, lan cuoi su dung execution timeout
        const timeoutMs = attempt <= 2 ? AXIOS_CONNECTION_TIMEOUT_MS : PISTON_EXECUTION_TIMEOUT_MS
        try {
            const response = await callPistonAPI(submit.language, submit.source_code, timeoutMs)
            // Neu thanh cong, lay output raw string
            // Piston tra ve cac truong run, stdout, stderr, output ... duoc chon output raw string
            const output = response?.run?.output ?? response?.output ?? ''
            return { room_id: submit.room_id, isError: false, output }
        } catch (err) {
            lastError = err
            // Kiem tra loai loi
            const status = err?.response?.status
            // Loi 4xx: khong retry, tra ve ngay ket qua loi
            if (status && status >= 400 && status < 500) {
                const msg = err?.response?.data?.message || err.message || 'Client error'
                return { room_id: submit.room_id, isError: true, output: msg }
            }
            // Loi 5xx hoac lo network: chi retry neu chua het max retry
            if (attempt < MAX_RETRIES) {
                // Tang delay theo luc do
                await sleep(attempt * RETRY_DELAY_MS)
                continue
            }
            // Da vuot qua so lan retry, tra ve loi cuối cùng
            const msg = err?.response?.data?.message || err.message || 'Server error'
            return { room_id: submit.room_id, isError: true, output: msg }
        }
    }
    // Neu khong bao gio tra ve tren, tra ve loi chung
    const fallbackMsg = lastError?.message || 'Unknown error'
    return { room_id: submit.room_id, isError: true, output: fallbackMsg }
    // >>>>>--- ket thuc xu ly submit ---<<<<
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

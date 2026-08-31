const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const JUDGE_URL = process.env.JUDGE_URL
const JUDGE_SUBMIT_TIMEOUT_MS = 5000
const JUDGE_POLL_TIMEOUT_MS = 3000
const MAX_RETRIES = 3
const MAX_POLL_ATTEMPTS = 10
const POLL_INTERVAL_MS = process.env.NODE_ENV === 'test' ? 0 : 2000
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

// Status codes của Judge0
const JUDGE_STATUS = {
    IN_QUEUE: 1,
    PROCESSING: 2,
    ACCEPTED: 3,
    WRONG_ANSWER: 4,
    TIME_LIMIT_EXCEEDED: 5,
    COMPILATION_ERROR: 6,
    RUNTIME_ERROR_SIGSEGV: 7,
    RUNTIME_ERROR_SIGXFSZ: 8,
    RUNTIME_ERROR_SIGFPE: 9,
    RUNTIME_ERROR_SIGABRT: 10,
    RUNTIME_ERROR_NZEC: 11,
    RUNTIME_ERROR_OTHER: 12,
    INTERNAL_ERROR: 13,
    EXEC_FORMAT_ERROR: 14
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

function mapStatusToVerdict(statusId) {
    switch (statusId) {
        case JUDGE_STATUS.ACCEPTED: return { verdict: 'Accepted', isError: false }
        case JUDGE_STATUS.WRONG_ANSWER: return { verdict: 'Wrong Answer', isError: true }
        case JUDGE_STATUS.TIME_LIMIT_EXCEEDED: return { verdict: 'Time Limit Exceeded', isError: true }
        case JUDGE_STATUS.COMPILATION_ERROR: return { verdict: 'Compilation Error', isError: true }
        default:
            if (statusId >= 7 && statusId <= 12) return { verdict: 'Runtime Error', isError: true }
            return { verdict: 'System Error', isError: true }
    }
}

async function submitCode(job) {
    const response = await axios.post(`${JUDGE_URL}/submissions`, {
        language_id: job.language_id,
        source_code: Buffer.from(job.source_code).toString('base64'),
        stdin: Buffer.from(job.stdin || '').toString('base64')
    }, { timeout: JUDGE_SUBMIT_TIMEOUT_MS })
    return response.data.token
}

async function pollResult(token) {
    const response = await axios.get(`${JUDGE_URL}/submissions/${token}`, {
        timeout: JUDGE_POLL_TIMEOUT_MS
    })
    return response.data
}

/**
 * @param {Object} job - { submission_id, language_id, source_code, stdin }
 * @returns {Promise<Object>} result - { submission_id, isError, verdict, output }
 */
async function submitToJudge(job) {
    const { submission_id } = job
    let token = null

    // Bước 1: Submit code với retry
    for (let i = 1; i <= MAX_RETRIES; i++) {
        try {
            token = await submitCode(job)
            break
        } catch (error) {
            if (axios.isAxiosError(error) && error.response) {
                const status = error.response.status
                if (status >= 400 && status < 500) {
                    return { submission_id, isError: true, verdict: 'System Error',
                        output: `Submit rejected: HTTP ${status}` }
                }
            }
            if (i < MAX_RETRIES) await sleep(RETRY_DELAY_MS * i)
        }
    }

    if (!token) {
        return { submission_id, isError: true, verdict: 'System Error',
            output: 'Failed to submit code after maximum retries' }
    }

    // Bước 2: Poll kết quả
    for (let p = 1; p <= MAX_POLL_ATTEMPTS; p++) {
        await sleep(POLL_INTERVAL_MS)
        try {
            const data = await pollResult(token)
            const statusId = data.status && data.status.id

            if (statusId === JUDGE_STATUS.IN_QUEUE || statusId === JUDGE_STATUS.PROCESSING) {
                continue // Chưa có kết quả, tiếp tục đợi
            }

            const { verdict, isError } = mapStatusToVerdict(statusId)
            const output = data.stdout
                ? Buffer.from(data.stdout, 'base64').toString()
                : (data.stderr ? Buffer.from(data.stderr, 'base64').toString() : '')
            return { submission_id, isError, verdict, output }
        } catch (_) {
            // Lỗi poll: bỏ qua, thử lại vòng tiếp theo
        }
    }

    return { submission_id, isError: true, verdict: 'System Error',
        output: 'Judge did not return result within timeout' }
}

async function startWorker() {
    const connection = await aqmp.connect(RABBITMQ_URL)
    const channel = await connection.createChannel()
    await channel.assertQueue(QUEUE_NAME, { durable: true })
    channel.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return
        const job = JSON.parse(msg.content.toString())
        const result = await submitToJudge(job)
        console.log('>>> Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    submitToJudge, submitCode, pollResult, mapStatusToVerdict, sleep,
    MAX_RETRIES, MAX_POLL_ATTEMPTS, RETRY_DELAY_MS,
    POLL_INTERVAL_MS, JUDGE_SUBMIT_TIMEOUT_MS, JUDGE_POLL_TIMEOUT_MS,
    JUDGE_STATUS
}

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

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {Object} job - { submission_id, language_id, source_code, stdin }
 * @returns {Promise<Object>} result - { submission_id, isError, verdict, output }
 *   verdict: "Accepted" | "Wrong Answer" | "Time Limit Exceeded" | "Runtime Error" | "Compilation Error" | "System Error"
 */
async function submitToJudge(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - Buoc 1: POST den JUDGE_URL/submissions de submit code
    //     + Payload: { language_id, source_code (base64), stdin (base64) }
    //     + Timeout: 5s
    //     + Retry toi da 3 lan neu loi 5xx/network
    //     + Loi 4xx: abort ngay, tra ve verdict "System Error"
    //   - Buoc 2: Lay "token" tu response de polling
    //   - Buoc 3: Poll GET JUDGE_URL/submissions/{token} toi da 10 lan
    //     + Neu status.id la 1 (In Queue) hoac 2 (Processing): tiep tuc poll
    //     + Moi lan poll cach nhau khoang thoi gian cho mac dinh (2s)
    //     + Timeout poll: 3s
    //   - Map status.id sang verdict:
    //     + 3 = Accepted, 4 = Wrong Answer, 5 = Time Limit Exceeded
    //     + 6 = Compilation Error, 7-12 = Runtime Error, khac = System Error
    //   - Tra ve: { submission_id, isError, verdict, output }
    // =================================================================

    // ==================== Implementation ====================
    // Buoc 1: submit code
    const payload = {
        language_id: job.language_id,
        source_code: Buffer.from(job.source_code).toString('base64'),
        stdin: Buffer.from(job.stdin || '').toString('base64')
    };
    let token;
    let attempt = 0;
    while (attempt < MAX_RETRIES) {
        try {
            const resp = await axios.post(`${JUDGE_URL}/submissions`, payload, { timeout: JUDGE_SUBMIT_TIMEOUT_MS });
            token = resp.data && (resp.data.token || resp.data.id);
            break;
        } catch (err) {
            if (err.response && err.response.status >= 400 && err.response.status < 500) {
                // Loi 4xx -> tra ve System Error
                return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: err.message };
            }
            attempt++;
            if (attempt >= MAX_RETRIES) {
                return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: 'Max retry exceeded' };
            }
            console.log(`>>> Loi khi submit, thu lai lan ${attempt}`);
            await sleep(RETRY_DELAY_MS);
        }
    }

    // Buoc 2: poll ket qua
    let pollAttempts = 0;
    let verdict = 'System Error';
    let output = '';
    while (pollAttempts < MAX_POLL_ATTEMPTS) {
        try {
            const pollResp = await axios.get(`${JUDGE_URL}/submissions/${token}`, { timeout: JUDGE_POLL_TIMEOUT_MS });
            const statusId = pollResp.data?.status?.id ?? pollResp.data?.statusId ?? pollResp.data?.id;
            if (statusId === 1 || statusId === 2) {
                // still in queue or processing
                pollAttempts++;
                await sleep(POLL_INTERVAL_MS);
                continue;
            }
            // Map statusId sang verdict
            if (statusId === 3) verdict = 'Accepted';
            else if (statusId === 4) verdict = 'Wrong Answer';
            else if (statusId === 5) verdict = 'Time Limit Exceeded';
            else if (statusId === 6) verdict = 'Compilation Error';
            else if (statusId >= 7 && statusId <= 12) verdict = 'Runtime Error';
            else verdict = 'System Error';
            output = pollResp.data?.output ?? pollResp.data?.result?.output ?? '';
            break;
        } catch (e) {
            pollAttempts++;
            await sleep(POLL_INTERVAL_MS);
        }
    }

    return {
        submission_id: job.submission_id,
        isError: verdict !== 'Accepted',
        verdict,
        output
    };
    // ==================== End ====================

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
    submitToJudge, sleep,
    MAX_RETRIES, MAX_POLL_ATTEMPTS, RETRY_DELAY_MS,
    POLL_INTERVAL_MS, JUDGE_SUBMIT_TIMEOUT_MS, JUDGE_POLL_TIMEOUT_MS
}

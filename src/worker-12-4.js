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

    // >>> AI CODE HERE <<<
// Thuc hien gui code den judge va lay ket qua
// Buoc 1: submit code
let token = null;
let attempt = 0;
while (attempt < MAX_RETRIES) {
  try {
    const payload = {
      language_id: job.language_id,
      source_code: Buffer.from(job.source_code).toString('base64'),
      stdin: Buffer.from(job.stdin || '').toString('base64')
    };
    const response = await axios.post(`${JUDGE_URL}/submissions`, payload, { timeout: JUDGE_SUBMIT_TIMEOUT_MS });
    token = response.data.token;
    break; // submit thanh cong
  } catch (err) {
    // neu co response status 4xx thi tra ve System Error ngay
    if (err.response && err.response.status >= 400 && err.response.status < 500) {
      return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
    }
    attempt++;
    if (attempt >= MAX_RETRIES) {
      return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
    }
    // cho dem truoc khi thu lai
    await sleep(RETRY_DELAY_MS);
  }
}
// neu khong lay duoc token
if (!token) {
  return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
}
// Buoc 2: poll ket qua
let pollAttempts = 0;
while (pollAttempts < MAX_POLL_ATTEMPTS) {
  try {
    const pollResp = await axios.get(`${JUDGE_URL}/submissions/${token}`, { timeout: JUDGE_POLL_TIMEOUT_MS });
    const statusId = pollResp.data.status?.id;
    // if still in queue or processing, tiep tuc
    if (statusId === 1 || statusId === 2) {
      pollAttempts++;
      await sleep(POLL_INTERVAL_MS);
      continue;
    }
    // map statusId sang verdict
    let verdict;
    switch (statusId) {
      case 3:
        verdict = 'Accepted';
        break;
      case 4:
        verdict = 'Wrong Answer';
        break;
      case 5:
        verdict = 'Time Limit Exceeded';
        break;
      case 6:
        verdict = 'Compilation Error';
        break;
      default:
        if (statusId >= 7 && statusId <= 12) {
          verdict = 'Runtime Error';
        } else {
          verdict = 'System Error';
        }
    }
    const output = pollResp.data.stdout || pollResp.data.stderr || '';
    return { submission_id: job.submission_id, isError: false, verdict, output };
  } catch (err) {
    // Lỗi mạng hoac timeout, thu lai cho lan tiep theo
    pollAttempts++;
    await sleep(POLL_INTERVAL_MS);
  }
}
// Vuot qua so lan thu lai, tra ve loi he thong
return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };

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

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
    // Thuc hien submit code len judge va lay ket qua
const { submission_id, language_id, source_code, stdin } = job;
const payload = {
  language_id,
  source_code: Buffer.from(source_code).toString('base64'),
  stdin: Buffer.from(stdin || '').toString('base64')
};

// Buoc 1: POST request voi retry
let token = null;
for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
  try {
    console.log(`>> Gui yeu cau submit (lan ${attempt})`);
    const response = await axios.post(`${JUDGE_URL}/submissions`, payload, { timeout: JUDGE_SUBMIT_TIMEOUT_MS });
    token = response.data?.token;
    if (!token) {
      throw new Error('Khong tim thay token trong phan hoi');
    }
    break;
  } catch (err) {
    const status = err.response?.status;
    if (status && status >= 400 && status < 500) {
      console.error(`>> Loi client ${status}, khong retry`);
      return { submission_id, isError: true, verdict: 'System Error', output: err.message };
    }
    console.error(`>> Loi server hoac mang (lan ${attempt}): ${err.message}`);
    if (attempt < MAX_RETRIES) {
      await sleep(RETRY_DELAY_MS);
      continue;
    } else {
      return { submission_id, isError: true, verdict: 'System Error', output: err.message };
    }
  }
}

// Buoc 2: Poll ket qua
let verdict = 'System Error';
let output = '';
for (let poll = 1; poll <= MAX_POLL_ATTEMPTS; poll++) {
  try {
    console.log(`>> Poll ket qua (${poll}/${MAX_POLL_ATTEMPTS})`);
    const pollResp = await axios.get(`${JUDGE_URL}/submissions/${token}`, { timeout: JUDGE_POLL_TIMEOUT_MS });
    const statusId = pollResp.data?.status?.id;
    if (statusId === 1 || statusId === 2) {
      await sleep(POLL_INTERVAL_MS);
      continue;
    }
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
      case 7:
      case 8:
      case 9:
      case 10:
      case 11:
      case 12:
        verdict = 'Runtime Error';
        break;
      default:
        verdict = 'System Error';
    }
    output = pollResp.data?.output || pollResp.data?.result?.output || '';
    return { submission_id, isError: false, verdict, output };
  } catch (err) {
    console.error(`>> Loi khi poll (${poll}): ${err.message}`);
    if (poll < MAX_POLL_ATTEMPTS) {
      await sleep(POLL_INTERVAL_MS);
      continue;
    }
    return { submission_id, isError: true, verdict: 'System Error', output: err.message };
  }
}
return { submission_id, isError: true, verdict, output };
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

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

    // Thuc hien gui code den judge va lay ket qua
    // Buoc 1: gui POST den `${JUDGE_URL}/submissions` de submit code
    // Buoc 2: lay token tu response, sau do polling ket qua
    const payload = {
      language_id: job.language_id,
      source_code: Buffer.from(job.source_code).toString('base64'),
      stdin: Buffer.from(job.stdin || '').toString('base64')
    };
    let token;
    // Try submit toi judge, retry cho loi 5xx hoac loi mang
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const resp = await axios.post(`${JUDGE_URL}/submissions`, payload, { timeout: JUDGE_SUBMIT_TIMEOUT_MS });
        token = resp.data && resp.data.token;
        break;
      } catch (err) {
        const status = err.response ? err.response.status : null;
        // Loi client (4xx) => abort ngay va tra ve System Error
        if (status && status >= 400 && status < 500) {
          console.error(`>> Loi client ${status}: abort, tra ve System Error`);
          return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
        }
        // Loi 5xx hoac mang, cho retry neu con lan thu lai
        if (attempt < MAX_RETRIES - 1) {
          console.warn(`>> Loi ${status || 'network'} lan thu ${attempt + 1}, cho ${RETRY_DELAY_MS}ms`);
          await sleep(RETRY_DELAY_MS);
          continue;
        } else {
          console.error('>> Het lan thu lai, tra ve System Error');
          return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
        }
      }
    }
    // Neu khong co token sau qua trinh submit, tra ve loi he thong
    if (!token) {
      console.error('>> Khong lay duoc token tu judge');
      return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
    }
    // Poll ket qua tu judge, toi da MAX_POLL_ATTEMPTS lan
    for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
      try {
        const pollResp = await axios.get(`${JUDGE_URL}/submissions/${token}`, { timeout: JUDGE_POLL_TIMEOUT_MS });
        const data = pollResp.data;
        const statusId = data.status && data.status.id;
        // Neu con trong queue hoac dang xu ly, cho thoi gian tiep theo
        if (statusId === 1 || statusId === 2) {
          await sleep(POLL_INTERVAL_MS);
          continue;
        }
        // Map statusId sang verdict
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
        const output = data.output || '';
        return {
          submission_id: job.submission_id,
          isError: verdict !== 'Accepted',
          verdict,
          output
        };
      } catch (err) {
        console.error(`>> Loi polling lan thu ${i + 1}: ${err.message}`);
        if (i === MAX_POLL_ATTEMPTS - 1) {
          return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
        }
        await sleep(POLL_INTERVAL_MS);
      }
    }
    // Neu vuot qua so lan poll khong co ket qua, tra ve System Error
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

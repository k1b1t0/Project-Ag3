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

    // Thuc hien submit den judge va lay token
    const payload = {
      language_id: job.language_id,
      source_code: Buffer.from(job.source_code, 'utf8').toString('base64'),
      stdin: Buffer.from(job.stdin || '', 'utf8').toString('base64')
    };
    // ham gui request voi retry
    const submit = async () => {
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
          const response = await axios.post(`${JUDGE_URL}/submissions`, payload, { timeout: JUDGE_SUBMIT_TIMEOUT_MS });
          return response.data; // mong duong response co token
        } catch (err) {
          const status = err.response ? err.response.status : null;
          // 4xx loi client, khong retry
          if (status && status >= 400 && status < 500) {
            console.error('>> Loi client khi submit, status:', status);
            return { token: null, error: true };
          }
          if (attempt < MAX_RETRIES) {
            console.warn('>> Loi khi submit, thu lai lan', attempt + 1);
            await sleep(RETRY_DELAY_MS);
            continue;
          }
          console.error('>> Loi khi submit sau toan bo lan thu lai');
          return { token: null, error: true };
        }
      }
    };
    const submitResult = await submit();
    if (!submitResult || !submitResult.token) {
      return { submission_id: job.submission_id, isError: true, verdict: 'System Error', output: '' };
    }
    const token = submitResult.token;
    // Poll ket qua
    let verdict = 'System Error';
    let output = '';
    for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
      try {
        const pollResp = await axios.get(`${JUDGE_URL}/submissions/${token}`, { timeout: JUDGE_POLL_TIMEOUT_MS });
        const status = pollResp.data.status;
        if (status.id === 1 || status.id === 2) {
          // still processing, cho thoigian truoc lan tiep theo
          await sleep(POLL_INTERVAL_MS);
          continue;
        }
        // map status.id to verdict
        switch (status.id) {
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
            if (status.id >= 7 && status.id <= 12) {
              verdict = 'Runtime Error';
            } else {
              verdict = 'System Error';
            }
        }
        output = pollResp.data.output || '';
        break;
      } catch (err) {
        console.error('>> Loi khi poll ket qua, lan thu', i + 1, err.message);
        // neu loi 4xx hoac timeout, tiep tuc voi lan tiep theo
        await sleep(POLL_INTERVAL_MS);
      }
    }
    return { submission_id: job.submission_id, isError: verdict !== 'Accepted', verdict, output };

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

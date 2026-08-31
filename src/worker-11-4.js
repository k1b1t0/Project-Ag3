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

        // Thuc hien submit den judge service
    const payload = {
      language_id: job.language_id,
      source_code: Buffer.from(job.source_code, 'utf8').toString('base64'),
      stdin: Buffer.from(job.stdin || '', 'utf8').toString('base64'),
    };

    // Ham retry cho request POST
    const postWithRetry = async () => {
      let attempt = 0;
      while (true) {
        try {
          const resp = await axios.post(`${JUDGE_URL}/submissions`, payload, {
            timeout: JUDGE_SUBMIT_TIMEOUT_MS,
          });
          return resp.data;
        } catch (err) {
          attempt++;
          const status = err.response?.status;
          // Neu la 5xx hoac loi mang, thu lai
          if (attempt < MAX_RETRIES && (!status || (status >= 500 && status < 600))) {
            await sleep(RETRY_DELAY_MS);
            continue;
          }
          // Loi 4xx hoac vuot qua so lan thu lai
          return { error: true, verdict: 'System Error' };
        }
      }
    };

    const submitResult = await postWithRetry();
    if (submitResult.error) {
      return {
        submission_id: job.submission_id,
        isError: true,
        verdict: 'System Error',
        output: '',
      };
    }

    const token = submitResult.token;
    // Ham map status.id sang verdict
    const mapStatusToVerdict = (id) => {
      if (id === 3) return 'Accepted';
      if (id === 4) return 'Wrong Answer';
      if (id === 5) return 'Time Limit Exceeded';
      if (id === 6) return 'Compilation Error';
      if (id >= 7 && id <= 12) return 'Runtime Error';
      return 'System Error';
    };

    let verdict = 'System Error';
    let output = '';
    for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
      if (attempt > 0) await sleep(POLL_INTERVAL_MS);
      try {
        const pollResp = await axios.get(`${JUDGE_URL}/submissions/${token}`, {
          timeout: JUDGE_POLL_TIMEOUT_MS,
        });
        const data = pollResp.data;
        const statusId = data?.status?.id;
        if (statusId === 1 || statusId === 2) {
          // In Queue or Processing, continue polling
          continue;
        }
        verdict = mapStatusToVerdict(statusId);
        // Lay output tu ket qua
        if (verdict === 'Compilation Error') {
          output = data.compile_output || '';
        } else {
          output = data.stdout || data.stderr || '';
        }
        break;
      } catch (err) {
        // Neu loai loi 5xx, thu lai cho lan tiep theo
        const status = err.response?.status;
        if (!status || (status >= 500 && status < 600)) {
          if (attempt < MAX_POLL_ATTEMPTS - 1) await sleep(RETRY_DELAY_MS);
          continue;
        }
        // Loi khac => break with System Error
        verdict = 'System Error';
        output = '';
        break;
      }
    }

    return {
      submission_id: job.submission_id,
      isError: verdict !== 'Accepted',
      verdict,
      output,
    };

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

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
  // Decode job params and encode source_code, stdin to base64
  const payload = {
    language_id: job.language_id,
    source_code: Buffer.from(job.source_code, 'utf-8').toString('base64'),
    stdin: Buffer.from(job.stdin || '', 'utf-8').toString('base64')
  };

  // Helper to thuc hien request POST voi retry
  const postWithRetry = async () => {
    let attempt = 0;
    while (attempt < MAX_RETRIES) {
      try {
        const response = await axios.post(`${JUDGE_URL}/submissions`, payload, {
          timeout: JUDGE_SUBMIT_TIMEOUT_MS
        });
        return response.data; // expect { token: '...' }
      } catch (err) {
        // Neu loi 4xx -> system error ngay
        if (err.response && err.response.status >= 400 && err.response.status < 500) {
          return { error: true, verdict: 'System Error' };
        }
        // Neu loi 5xx hoac network error, retry
        attempt++;
        if (attempt >= MAX_RETRIES) {
          return { error: true, verdict: 'System Error' };
        }
        await sleep(RETRY_DELAY_MS);
      }
    }
  };

  const submitResult = await postWithRetry();
  if (submitResult.error) {
    return {
      submission_id: job.submission_id,
      isError: true,
      verdict: submitResult.verdict,
      output: ''
    };
  }

  const token = submitResult.token;
  // Buoc 3: Poll ket qua
  let attempts = 0;
  while (attempts < MAX_POLL_ATTEMPTS) {
    try {
      const pollResp = await axios.get(`${JUDGE_URL}/submissions/${token}?base64_encoded=true`, {
        timeout: JUDGE_POLL_TIMEOUT_MS
      });
      const status = pollResp.data.status; // expect { id: number }
      const id = status.id;
      // Neu trong queue hoac processing, tiep tuc
      if (id === 1 || id === 2) {
        attempts++;
        await sleep(POLL_INTERVAL_MS);
        continue;
      }
      // Mapping id -> verdict
      let verdict = 'System Error';
      if (id === 3) verdict = 'Accepted';
      else if (id === 4) verdict = 'Wrong Answer';
      else if (id === 5) verdict = 'Time Limit Exceeded';
      else if (id === 6) verdict = 'Compilation Error';
      else if (id >= 7 && id <= 12) verdict = 'Runtime Error';

      const output = pollResp.data.stdout ? Buffer.from(pollResp.data.stdout, 'base64').toString('utf-8') : '';
      return {
        submission_id: job.submission_id,
        isError: false,
        verdict,
        output
      };
    } catch (err) {
      // Khi network error trong polling, coi la system error
      return {
        submission_id: job.submission_id,
        isError: true,
        verdict: 'System Error',
        output: ''
      };
    }
  }

  // Neu vuot qua so lan poll cho phep ma van chua co ket qua
  return {
    submission_id: job.submission_id,
    isError: true,
    verdict: 'System Error',
    output: ''
  };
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

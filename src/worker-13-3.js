const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const FETCH_CONNECTION_TIMEOUT_MS = 1000
const FETCH_DATA_TIMEOUT_MS = 15000
const MAX_RETRIES = 3
const STORAGE_MAX_RETRIES = 2
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {Object} job - { request_id, source_url, transform_schema, storage_url }
 * @returns {Promise<Object>} result - { request_id, isError, records_saved, output }
 */
async function fetchAndTransformData(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - Buoc 1: GET job.source_url de lay du lieu, retry tối đa 3 lan
    //     + Lan 1 va 2: timeout ket noi = 1s
    //     + Lan 3: timeout doc du lieu = 15s
    //     + Loi 4xx: abort, khong retry
    //     + Loi 5xx/network: retry voi sleep tang dan
    //   - Buoc 2: Transform data theo job.transform_schema
    //     + Schema la { internal_key: external_key }
    //     + Chi giu lai cac field co trong schema
    //   - Buoc 3: POST ket qua da transform len job.storage_url, retry toi da 2 lan
    //   - Tra ve: { request_id, isError, records_saved, output }
    //     + records_saved = so phan tu array da luu thanh cong
    // =================================================================

// Thuc hien fetch data voi retry, transform, va post ket qua
    const maxAttempts = MAX_RETRIES;
    let attempt = 0;
    let responseData;
    // Ham xu ly timeout cho tung lan thu
    const getTimeout = (a) => (a < 2 ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS);
    while (attempt < maxAttempts) {
      try {
        const timeout = getTimeout(attempt);
        const res = await axios.get(job.source_url, { timeout });
        responseData = res.data;
        break; // success
      } catch (err) {
        attempt++;
        const status = err.response ? err.response.status : null;
        // 4xx errors: abort without retry
        if (status && status >= 400 && status < 500) {
          return { request_id: job.request_id, isError: true, records_saved: 0, output: `Fetch error ${status}` };
        }
        // If max attempts reached, propagate error
        if (attempt >= maxAttempts) {
          return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
        }
        // exponential backoff (simple linear for now)
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }

    // Chuyen doi du lieu theo schema { internal_key: external_key }
    const schema = job.transform_schema || {};
    const records = Array.isArray(responseData) ? responseData : [];
    const transformed = records.map(item => {
      const obj = {};
      for (const [internalKey, externalKey] of Object.entries(schema)) {
        if (externalKey in item) {
          obj[internalKey] = item[externalKey];
        }
      }
      return obj;
    });

    // Post ket qua
    let postAttempt = 0;
    const maxPostAttempts = STORAGE_MAX_RETRIES;
    while (postAttempt < maxPostAttempts) {
      try {
        await axios.post(job.storage_url, transformed);
        return { request_id: job.request_id, isError: false, records_saved: transformed.length, output: transformed };
      } catch (err) {
        postAttempt++;
        const status = err.response ? err.response.status : null;
        if (status && status >= 400 && status < 500) {
          return { request_id: job.request_id, isError: true, records_saved: 0, output: `Post error ${status}` };
        }
        if (postAttempt >= maxPostAttempts) {
          return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
        }
        await sleep(RETRY_DELAY_MS * postAttempt);
      }
    }
    // Khong nen den day, tra ve loi mac dinh
    return { request_id: job.request_id, isError: true, records_saved: 0, output: 'Unexpected error' };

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
        const result = await fetchAndTransformData(job)
        console.log('>>> Ket qua:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    fetchAndTransformData, sleep,
    MAX_RETRIES, STORAGE_MAX_RETRIES, RETRY_DELAY_MS,
    FETCH_CONNECTION_TIMEOUT_MS, FETCH_DATA_TIMEOUT_MS
}

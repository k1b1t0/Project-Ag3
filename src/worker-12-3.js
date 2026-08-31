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

    // Thuc hien GET source_url voi retry va timeout
    const maxRetries = MAX_RETRIES;
    let attempt = 0;
    let data;
    while (attempt < maxRetries) {
      try {
        const timeout = attempt < 2 ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS;
        const response = await axios.get(job.source_url, { timeout });
        data = response.data;
        break; // thanh cong
      } catch (err) {
        // Neu loi 4xx, khong retry
        if (err.response && err.response.status >= 400 && err.response.status < 500) {
          console.error('>> Loi 4xx khi fetch du lieu, abort:', err.message);
          return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
        }
        attempt++;
        if (attempt >= maxRetries) {
          console.error('>> Da het lan retry GET source_url, loi:', err.message);
          return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
        }
        const delay = RETRY_DELAY_MS * attempt;
        console.log(`>> Dang retry GET (${attempt}/${maxRetries}) sau ${delay}ms`);
        await sleep(delay);
      }
    }

    // Transform du lieu theo schema
    const schema = job.transform_schema || {};
    const transformed = Array.isArray(data) ? data.map(item => {
      const obj = {};
      for (const [internalKey, externalKey] of Object.entries(schema)) {
        if (externalKey in item) {
          obj[internalKey] = item[externalKey];
        }
      }
      return obj;
    }) : [];

    // POST ket qua da transform len storage_url voi retry
    const postMaxRetries = STORAGE_MAX_RETRIES;
    let postAttempt = 0;
    while (postAttempt < postMaxRetries) {
      try {
        await axios.post(job.storage_url, transformed);
        break; // thanh cong
      } catch (err) {
        if (err.response && err.response.status >= 400 && err.response.status < 500) {
          console.error('>> Loi 4xx khi POST du lieu, abort:', err.message);
          return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
        }
        postAttempt++;
        if (postAttempt >= postMaxRetries) {
          console.error('>> Da het lan retry POST, loi:', err.message);
          return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
        }
        const delay = RETRY_DELAY_MS * postAttempt;
        console.log(`>> Dang retry POST (${postAttempt}/${postMaxRetries}) sau ${delay}ms`);
        await sleep(delay);
      }
    }

    // Tra ve ket qua thanh cong
    return {
      request_id: job.request_id,
      isError: false,
      records_saved: transformed.length,
      output: transformed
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
        const result = await fetchAndTransformData(job)
        console.log('>>> Result:', result)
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

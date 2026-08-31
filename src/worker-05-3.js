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

    // Thuc hien fetch va transform du lieu
    try {
      const { request_id, source_url, transform_schema, storage_url } = job;
      let fetchedData;
      // Buoc 1: GET source_url voi retry
      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          const timeout = attempt < 3 ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS;
          const response = await axios.get(source_url, { timeout });
          fetchedData = response.data;
          break;
        } catch (err) {
          const status = err.response?.status;
          if (status && status >= 400 && status < 500) {
            console.error(`>>> loi 4xx khi fetch du lieu: ${status}`);
            return { request_id, isError: true, records_saved: 0, output: `Client error ${status}` };
          }
          if (attempt < MAX_RETRIES) {
            console.warn(`>>> thu lai GET lan ${attempt}, loi: ${err.message}`);
            await sleep(RETRY_DELAY_MS * attempt);
            continue;
          }
          console.error(`>>> lai thu GET ${MAX_RETRIES} lan that bai`);
          return { request_id, isError: true, records_saved: 0, output: err.message };
        }
      }
      // Buoc 2: Transform du lieu
      let transformed = [];
      if (Array.isArray(fetchedData)) {
        transformed = fetchedData.map(item => {
          const obj = {};
          for (const [internalKey, externalKey] of Object.entries(transform_schema)) {
            if (externalKey in item) {
              obj[internalKey] = item[externalKey];
            }
          }
          return obj;
        });
      } else if (typeof fetchedData === 'object' && fetchedData !== null) {
        const obj = {};
        for (const [internalKey, externalKey] of Object.entries(transform_schema)) {
          if (externalKey in fetchedData) {
            obj[internalKey] = fetchedData[externalKey];
          }
        }
        transformed = [obj];
      } else {
        console.error('>>> du lieu khong hop le duoc tra ve tu source_url');
        return { request_id, isError: true, records_saved: 0, output: 'Invalid data format' };
      }
      // Buoc 3: POST ket qua len storage_url voi retry
      let recordsSaved = 0;
      for (let attempt = 1; attempt <= STORAGE_MAX_RETRIES; attempt++) {
        try {
          await axios.post(storage_url, transformed, { timeout: FETCH_DATA_TIMEOUT_MS });
          recordsSaved = transformed.length;
          break;
        } catch (err) {
          if (attempt < STORAGE_MAX_RETRIES) {
            console.warn(`>>> thu lai POST lan ${attempt}, loi: ${err.message}`);
            await sleep(RETRY_DELAY_MS * attempt);
            continue;
          }
          console.error(`>>> POST that bai sau ${STORAGE_MAX_RETRIES} lan`);
          return { request_id, isError: true, records_saved: 0, output: err.message };
        }
      }
      return { request_id, isError: false, records_saved: recordsSaved, output: transformed };
    } catch (e) {
      console.error('>>> loi trong fetchAndTransformData:', e);
      return { request_id: job?.request_id || null, isError: true, records_saved: 0, output: e.message };
    }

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

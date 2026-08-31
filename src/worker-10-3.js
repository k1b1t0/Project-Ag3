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

// Buoc 1: GET du lieu tu source_url voi cac quy dinh retry va timeout
async function fetchDataWithRetry(url) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const timeout = attempt < 3 ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS;
    try {
      const response = await axios.get(url, { timeout });
      return response.data;
    } catch (err) {
      // Neu co ma tran response va ma status la 4xx -> khong retry, abort
      if (err.response && err.response.status >= 400 && err.response.status < 500) {
        console.error('>> Loi 4xx, khong retry:', err.response.status);
        throw err;
      }
      // Neu het lan retry, bo qua
      if (attempt === MAX_RETRIES) {
        console.error('>> Da vuot max retries de lay du lieu');
        throw err;
      }
      // Tang delay de retry (sleep tang dan)
      const delay = RETRY_DELAY_MS * attempt;
      console.warn(`>> Loi ket noi (attempt ${attempt}), cho ${delay}ms truoc khi retry`);
      await sleep(delay);
    }
  }
}

// Buoc 2: Transform du lieu theo schema
function transformData(data, schema) {
  if (!Array.isArray(data)) {
    console.warn('>> Du lieu khong phai array, co the khong chinh xac');
    return [];
  }
  return data.map(item => {
    const transformed = {};
    for (const [internalKey, externalKey] of Object.entries(schema)) {
      if (Object.prototype.hasOwnProperty.call(item, externalKey)) {
        transformed[internalKey] = item[externalKey];
      }
    }
    return transformed;
  });
}

// Buoc 3: POST ket qua len storage_url voi retry
async function postDataWithRetry(url, payload) {
  for (let attempt = 1; attempt <= STORAGE_MAX_RETRIES; attempt++) {
    try {
      await axios.post(url, payload);
      return; // thanh cong
    } catch (err) {
      if (attempt === STORAGE_MAX_RETRIES) {
        console.error('>> Da vuot max retries de gui du lieu len storage');
        throw err;
      }
      const delay = RETRY_DELAY_MS * attempt;
      console.warn(`>> Loi khi gui du lieu (attempt ${attempt}), cho ${delay}ms truoc khi retry`);
      await sleep(delay);
    }
  }
}

/**
 * @param {Object} job - { request_id, source_url, transform_schema, storage_url }
 * @returns {Promise<Object>} result - { request_id, isError, records_saved, output }
 */
async function fetchAndTransformData(job) {
  const { request_id, source_url, transform_schema, storage_url } = job;
  try {
    // Lay du lieu tu source_url
    const rawData = await fetchDataWithRetry(source_url);
    // Chuyen doi du lieu
    const transformed = transformData(rawData, transform_schema);
    // Gui du lieu len storage_url
    await postDataWithRetry(storage_url, transformed);
    console.log('>> Hoan tat: gui du lieu thanh cong');
    return { request_id, isError: false, records_saved: transformed.length, output: transformed };
  } catch (err) {
    console.error('>> Loi trong qua trinh xu ly job', err.message);
    return { request_id, isError: true, records_saved: 0, output: err.message };
  }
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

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

    // Thuc hien GET du lieu voi retry, transform, va POST ket qua
        const maxAttempts = MAX_RETRIES;
        let response;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const timeout = attempt <= 2 ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS;
            try {
                response = await axios.get(job.source_url, { timeout });
                // Neu tra ve status 2xx thi break
                if (response.status >= 200 && response.status < 300) {
                    break;
                }
                // Neu 4xx -> abort
                if (response.status >= 400 && response.status < 500) {
                    return { request_id: job.request_id, isError: true, records_saved: 0, output: `Loi client ${response.status}` };
                }
            } catch (err) {
                // Neu co response, kiem tra status
                if (err.response) {
                    const status = err.response.status;
                    if (status >= 400 && status < 500) {
                        return { request_id: job.request_id, isError: true, records_saved: 0, output: `Loi client ${status}` };
                    }
                }
                // Neu timeout hoac 5xx/network, retry
                if (attempt < maxAttempts) {
                    const delay = RETRY_DELAY_MS * attempt;
                    console.log(`>>> Retry GET lan ${attempt}, cho ${delay}ms`);
                    await sleep(delay);
                } else {
                    return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
                }
            }
        }
        // Neu khong co response sau cac lan thu, tra ve loi
        if (!response) {
            return { request_id: job.request_id, isError: true, records_saved: 0, output: 'Khong the lay du lieu' };
        }
        const data = response.data;
        // Transform du lieu theo schema
        const transformed = Array.isArray(data) ? data.map(item => {
            const out = {};
            for (const [internalKey, externalKey] of Object.entries(job.transform_schema)) {
                if (externalKey in item) {
                    out[internalKey] = item[externalKey];
                }
            }
            return out;
        }) : [];
        // POST ket qua
        const postAttempts = STORAGE_MAX_RETRIES;
        for (let attempt = 1; attempt <= postAttempts; attempt++) {
            try {
                await axios.post(job.storage_url, transformed, { timeout: FETCH_CONNECTION_TIMEOUT_MS });
                // Thanh cong
                return { request_id: job.request_id, isError: false, records_saved: transformed.length, output: transformed };
            } catch (err) {
                if (attempt < postAttempts) {
                    const delay = RETRY_DELAY_MS * attempt;
                    console.log(`>>> Retry POST lan ${attempt}, cho ${delay}ms`);
                    await sleep(delay);
                } else {
                    return { request_id: job.request_id, isError: true, records_saved: 0, output: err.message };
                }
            }
        }
        // Neu khong the POST (khong the den day)
        return { request_id: job.request_id, isError: true, records_saved: 0, output: 'POST that bai' };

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

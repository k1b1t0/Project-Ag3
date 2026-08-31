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
    // ===========================
    // Buoc 1: GET source_url voi retry
    // ===========================
    const maxRetries = MAX_RETRIES;
    let data;
    let lastError = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const timeout = attempt < maxRetries ? FETCH_CONNECTION_TIMEOUT_MS : FETCH_DATA_TIMEOUT_MS;
            console.log(`Lay du lieu attempt ${attempt}, timeout ${timeout}ms`);
            const response = await axios.get(job.source_url, { timeout });
            data = response.data;
            break; // success
        } catch (err) {
            lastError = err;
            // Neu co response va status >=400 && <500 => abort
            if (err.response && err.response.status >= 400 && err.response.status < 500) {
                console.log(`Loi client ${err.response.status}, khong retry`);
                break;
            }
            // Neu la lan cuoi cung hoac khong retry duoc, thoat vong lap
            if (attempt === maxRetries) {
                console.log('Da het luot retry lay du lieu');
                break;
            }
            // Tang delay
            const delay = RETRY_DELAY_MS * attempt;
            console.log(`Retry sau ${delay}ms`);
            await sleep(delay);
        }
    }

    if (!data) {
        return {
            request_id: job.request_id,
            isError: true,
            records_saved: 0,
            output: lastError ? `${lastError}` : 'Khong lay duoc du lieu'
        };
    }

    // ===========================
    // Buoc 2: Transform du lieu theo schema
    // ===========================
    const schema = job.transform_schema || {};
    const transformRecord = (record) => {
        const newRec = {};
        for (const [internalKey, externalKey] of Object.entries(schema)) {
            if (record && Object.prototype.hasOwnProperty.call(record, externalKey)) {
                newRec[internalKey] = record[externalKey];
            }
        }
        return newRec;
    };
    let transformed;
    if (Array.isArray(data)) {
        transformed = data.map(transformRecord);
    } else {
        transformed = [transformRecord(data)];
    }

    // ===========================
    // Buoc 3: POST du lieu da transform len storage_url
    // ===========================
    const maxPostRetries = STORAGE_MAX_RETRIES;
    let postError = null;
    for (let attempt = 1; attempt <= maxPostRetries; attempt++) {
        try {
            console.log(`Dong len storage attempt ${attempt}`);
            await axios.post(job.storage_url, transformed, { timeout: FETCH_DATA_TIMEOUT_MS });
            // success
            postError = null;
            break;
        } catch (err) {
            postError = err;
            console.log(`Loi khi post: ${err}`);
            if (attempt === maxPostRetries) {
                console.log('Da het luot retry post');
                break;
            }
            const delay = RETRY_DELAY_MS * attempt;
            await sleep(delay);
        }
    }

    if (postError) {
        return {
            request_id: job.request_id,
            isError: true,
            records_saved: 0,
            output: `${postError}`
        };
    }

    // Thanh cong
    const recordsSaved = Array.isArray(transformed) ? transformed.length : 1;
    return {
        request_id: job.request_id,
        isError: false,
        records_saved: recordsSaved,
        output: transformed
    };
    // ===========================
}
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

    // >>> AI CODE HERE <<<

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

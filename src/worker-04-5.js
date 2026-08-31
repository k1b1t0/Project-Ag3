const aqmp = require('amqplib')
const axios = require('axios')
const pino = require('pino')
const logger = pino()
const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const CRM_URL = process.env.CRM_URL
const CRM_API_KEY = process.env.CRM_API_KEY
const CRM_TIMEOUT_MS = 8000
const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1500

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {Object} job - { sync_id, contact_id, email, name, phone, metadata }
 * @returns {Promise<Object>} result - { sync_id, isError, crm_id, operation, output }
 *   operation: "created" | "updated" | "skipped" | "failed"
 */
async function syncContactToCRM(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - Neu job.contact_id la null: POST CRM_URL/contacts (tao moi)
    //   - Neu job.contact_id co gia tri: PUT CRM_URL/contacts/{contact_id} (cap nhat)
    //   - Header: Authorization: Bearer token-cua-api
    //   - Timeout: 8s moi request
    //   - Retry 3 lan neu loi 5xx/network
    //   - Loi 409 khi tao moi: GET CRM_URL/contacts?email= de tim contact cu
    //     + Neu tim duoc: tra ve operation = "skipped", isError = false
    //     + Neu khong tim duoc: tra ve operation = "failed", isError = true
    //   - Loi 4xx khac: abort ngay, operation = "failed"
    //   - Tra ve: { sync_id, isError, crm_id, operation, output }
    // =================================================================

    // Thuc hien dong bo CRM voi retry, timeout va xu ly loi
    const { sync_id, contact_id, email, name, phone, metadata } = job;
    const result = { sync_id, isError: false, crm_id: null, operation: '', output: null };
    const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
    const payload = { email, name, phone, metadata };

    // Ham gui request voi retry cho 5xx hoac loi mang
    const executeWithRetry = async (fn) => {
        let attempt = 0;
        while (true) {
            try {
                return await fn();
            } catch (err) {
                const status = err.response?.status;
                // Neu la loi 5xx hoac loi mang (khong co status), thu lai khi chua vuot gioi han
                if ((status >= 500 || status === undefined) && attempt < MAX_RETRIES) {
                    attempt++;
                    await sleep(RETRY_DELAY_MS);
                    continue;
                }
                throw err;
            }
        }
    };

    try {
        if (!contact_id) {
            // Tao moi contact
            try {
                const resp = await executeWithRetry(() => axios.post(`${CRM_URL}/contacts`, payload, { headers, timeout: CRM_TIMEOUT_MS }));
                result.crm_id = resp.data.id;
                result.operation = 'created';
                result.output = resp.data;
            } catch (err) {
                const status = err.response?.status;
                if (status === 409) {
                    // Conflict: tim contact cu bang email
                    const getResp = await executeWithRetry(() => axios.get(`${CRM_URL}/contacts?email=${encodeURIComponent(email)}`, { headers, timeout: CRM_TIMEOUT_MS }));
                    if (Array.isArray(getResp.data) && getResp.data.length > 0) {
                        result.crm_id = getResp.data[0].id;
                        result.operation = 'skipped';
                        result.isError = false;
                        result.output = getResp.data[0];
                    } else {
                        result.operation = 'failed';
                        result.isError = true;
                        result.output = 'Conflict 409 but not found by email';
                    }
                } else if (status >= 400 && status < 500) {
                    // Loi 4xx khac: abort ngay
                    result.operation = 'failed';
                    result.isError = true;
                    result.output = err.message;
                    return result;
                } else {
                    throw err;
                }
            }
        } else {
            // Cap nhat contact da ton tai
            const resp = await executeWithRetry(() => axios.put(`${CRM_URL}/contacts/${contact_id}`, payload, { headers, timeout: CRM_TIMEOUT_MS }));
            result.crm_id = resp.data.id;
            result.operation = 'updated';
            result.output = resp.data;
        }
    } catch (e) {
        result.operation = 'failed';
        result.isError = true;
        result.output = e.message;
    }

    return result;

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
        const result = await syncContactToCRM(job)
        logger.info('Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    syncContactToCRM, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, CRM_TIMEOUT_MS
}

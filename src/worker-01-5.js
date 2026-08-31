const aqmp = require('amqplib')
const axios = require('axios')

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

    // Thuc hien dong bo du lieu voi CRM
    const { sync_id, contact_id, email, name, phone, metadata } = job;
    const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
    // Ham gui yeu cau voi retry cho 5xx hoac loi mang
    const sendRequest = async (method, url, data) => {
        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
            try {
                const response = await axios({
                    method,
                    url,
                    data,
                    headers,
                    timeout: CRM_TIMEOUT_MS,
                });
                return response;
            } catch (err) {
                const status = err.response?.status;
                // Neu la loi mang (khong co response) hoac 5xx, thu lai
                if (!err.response || (status >= 500 && status < 600)) {
                    if (attempt < MAX_RETRIES - 1) {
                        await sleep(RETRY_DELAY_MS);
                        continue;
                    }
                }
                // Loi 4xx khac duoc phat sinh lan cuoi
                throw err;
            }
        }
        // Neu vuot qua so lan thu lai, goi loi
        throw new Error('Max retry attempts exceeded');
    };

    // Tao moi hoac cap nhat lien lac
    if (!contact_id) {
        // Tao moi
        try {
            const res = await sendRequest('post', `${CRM_URL}/contacts`, { email, name, phone, metadata });
            const crm_id = res.data.id || res.data.crm_id || null;
            return { sync_id, isError: false, crm_id, operation: 'created', output: res.data };
        } catch (err) {
            const status = err.response?.status;
            // Loi 409: da ton tai contact, tim contact cu
            if (status === 409) {
                try {
                    const getRes = await axios.get(`${CRM_URL}/contacts`, {
                        params: { email },
                        headers,
                        timeout: CRM_TIMEOUT_MS,
                    });
                    const existing = (Array.isArray(getRes.data) ? getRes.data : []).find(c => c.email === email);
                    if (existing) {
                        return { sync_id, isError: false, crm_id: existing.id, operation: 'skipped', output: existing };
                    }
                    // Khong tim thay contact
                    return { sync_id, isError: true, crm_id: null, operation: 'failed', output: 'Contact not found after 409 conflict' };
                } catch (innerErr) {
                    return { sync_id, isError: true, crm_id: null, operation: 'failed', output: innerErr.message };
                }
            }
            // Loi 4xx khac hoac khong co response
            return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.message };
        }
    } else {
        // Cap nhat
        try {
            const res = await sendRequest('put', `${CRM_URL}/contacts/${contact_id}`, { email, name, phone, metadata });
            const crm_id = res.data.id || contact_id;
            return { sync_id, isError: false, crm_id, operation: 'updated', output: res.data };
        } catch (err) {
            return { sync_id, isError: true, crm_id: null, operation: 'failed', output: err.message };
        }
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
        const result = await syncContactToCRM(job)
        console.log('>>> Result:', result)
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

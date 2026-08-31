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

    // Thuc hien sync contact den CRM
    const headers = { Authorization: `Bearer ${CRM_API_KEY}` };
    const timeout = CRM_TIMEOUT_MS;

    const makeRequest = async (method, url, data) => {
        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            try {
                const resp = await axios({
                    method,
                    url,
                    data,
                    headers,
                    timeout,
                });
                return resp;
            } catch (err) {
                const status = err.response?.status;
                // Neu error 5xx hoac khong co response (network)
                if (!err.response || (status >= 500 && status < 600)) {
                    if (attempt < MAX_RETRIES) {
                        await sleep(RETRY_DELAY_MS);
                        continue;
                    }
                }
                // Cac loai 4xx khac hoac het luot retry => bao loi
                throw err;
            }
        }
    };

    // Neu khong co contact_id => tao moi (POST)
    if (!job.contact_id) {
        try {
            const resp = await makeRequest('post', `${CRM_URL}/contacts`, {
                email: job.email,
                name: job.name,
                phone: job.phone,
                metadata: job.metadata,
            });
            return {
                sync_id: job.sync_id,
                isError: false,
                crm_id: resp.data.id,
                operation: 'created',
                output: resp.data,
            };
        } catch (err) {
            if (err.response && err.response.status === 409) {
                // Conflict: tim contact cu theo email
                try {
                    const getResp = await axios.get(`${CRM_URL}/contacts`, {
                        params: { email: job.email },
                        headers,
                        timeout,
                    });
                    const contacts = getResp.data;
                    if (Array.isArray(contacts) && contacts.length > 0) {
                        const existing = contacts[0];
                        return {
                            sync_id: job.sync_id,
                            isError: false,
                            crm_id: existing.id,
                            operation: 'skipped',
                            output: existing,
                        };
                    }
                } catch (_) {
                    // ignore, fallback to failed
                }
                return {
                    sync_id: job.sync_id,
                    isError: true,
                    crm_id: null,
                    operation: 'failed',
                    output: err.response?.data,
                };
            }
            // Loi 4xx khac hoac khong retry duoc
            return {
                sync_id: job.sync_id,
                isError: true,
                crm_id: null,
                operation: 'failed',
                output: err.response?.data,
            };
        }
    }

    // Neu da co contact_id => cap nhat (PUT)
    try {
        const resp = await makeRequest('put', `${CRM_URL}/contacts/${job.contact_id}`, {
            email: job.email,
            name: job.name,
            phone: job.phone,
            metadata: job.metadata,
        });
        return {
            sync_id: job.sync_id,
            isError: false,
            crm_id: resp.data.id,
            operation: 'updated',
            output: resp.data,
        };
    } catch (err) {
        // Bất kỳ lỗi nào (4xx, 5xx) => thất bại
        return {
            sync_id: job.sync_id,
            isError: true,
            crm_id: null,
            operation: 'failed',
            output: err.response?.data,
        };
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

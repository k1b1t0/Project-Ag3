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

function buildHeaders() {
    return { 'Authorization': `Bearer ${CRM_API_KEY}`, 'Content-Type': 'application/json' }
}

function buildContactPayload(job) {
    return { email: job.email, name: job.name, phone: job.phone, metadata: job.metadata }
}

async function createContact(payload) {
    const response = await axios.post(`${CRM_URL}/contacts`, payload, {
        timeout: CRM_TIMEOUT_MS, headers: buildHeaders()
    })
    return response.data
}

async function updateContact(contact_id, payload) {
    const response = await axios.put(`${CRM_URL}/contacts/${contact_id}`, payload, {
        timeout: CRM_TIMEOUT_MS, headers: buildHeaders()
    })
    return response.data
}

async function findContactByEmail(email) {
    const response = await axios.get(`${CRM_URL}/contacts`, {
        params: { email }, timeout: CRM_TIMEOUT_MS, headers: buildHeaders()
    })
    return response.data
}

/**
 * @param {Object} job - { sync_id, contact_id, email, name, phone, metadata }
 * @returns {Promise<Object>} result - { sync_id, isError, crm_id, operation, output }
 */
async function syncContactToCRM(job) {
    const { sync_id, contact_id } = job
    const payload = buildContactPayload(job)

    for (let i = 1; i <= MAX_RETRIES; i++) {
        try {
            if (!contact_id) {
                // Tạo mới: POST /contacts
                const data = await createContact(payload)
                return { sync_id, isError: false, crm_id: data.id, operation: 'created',
                    output: 'Contact created successfully' }
            } else {
                // Cập nhật: PUT /contacts/{id}
                const data = await updateContact(contact_id, payload)
                return { sync_id, isError: false, crm_id: contact_id, operation: 'updated',
                    output: 'Contact updated successfully' }
            }
        } catch (error) {
            if (axios.isAxiosError(error) && error.response) {
                const status = error.response.status

                // 409 Conflict (duplicate email khi create): tìm contact cũ
                if (status === 409 && !contact_id) {
                    try {
                        const existing = await findContactByEmail(job.email)
                        const existingId = existing && (existing.id || (existing[0] && existing[0].id))
                        return { sync_id, isError: false, crm_id: existingId || null,
                            operation: 'skipped', output: 'Contact already exists in CRM' }
                    } catch (_) {
                        return { sync_id, isError: true, crm_id: null, operation: 'failed',
                            output: 'Conflict: contact exists but could not retrieve' }
                    }
                }

                // 4xx khác: abort
                if (status >= 400 && status < 500) {
                    return { sync_id, isError: true, crm_id: null, operation: 'failed',
                        output: `CRM rejected request: HTTP ${status}` }
                }
                // 5xx: retry
            }
            // Lỗi network: retry
            if (i < MAX_RETRIES) await sleep(RETRY_DELAY_MS * i)
        }
    }

    return { sync_id, isError: true, crm_id: null, operation: 'failed',
        output: 'CRM sync failed after maximum retries' }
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
    syncContactToCRM, createContact, updateContact, findContactByEmail, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, CRM_TIMEOUT_MS
}

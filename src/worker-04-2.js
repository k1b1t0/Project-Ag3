const aqmp = require('amqplib')
const axios = require('axios')
const pino = require('pino')
const logger = pino()
const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const WEBHOOK_TIMEOUT_MS = 5000
const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Ham gui webhook notification
 * @param {Object} job - { notification_id, webhook_url, payload, event_type }
 * @returns {Promise<Object>} ketqua - { notification_id, isError, status, output }
 *   status: "delivered" | "failed" | "rejected"
 */
async function sendWebhookNotification(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    let attempt = 1
    while (attempt <= MAX_RETRIES) {
        try {
            const response = await axios.post(job.webhook_url, job.payload, {
                headers: { 'X-Notification-ID': job.notification_id },
                timeout: WEBHOOK_TIMEOUT_MS,
                validateStatus: () => true
            })

            const status = response.status
            if (status >= 200 && status < 300) {
                return { notification_id: job.notification_id, isError: false, status: 'delivered', output: response.data }
            }

            if (status === 429) {
                if (attempt === MAX_RETRIES) break
                await sleep(RETRY_DELAY_MS * attempt * 2)
                attempt++
                continue
            }

            if (status >= 400 && status < 500) {
                return { notification_id: job.notification_id, isError: true, status: 'rejected', output: { status, data: response.data } }
            }

            // loi 5xx
            throw new Error(`Lỗi máy chủ: ${status}`)
        } catch (error) {
            if (attempt === MAX_RETRIES) {
                return { notification_id: job.notification_id, isError: true, status: 'failed', output: error.message }
            }
            await sleep(RETRY_DELAY_MS * attempt)
            attempt++
        }
    }

    return { notification_id: job.notification_id, isError: true, status: 'failed', output: 'Max retries exceeded' }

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
        const result = await sendWebhookNotification(job)
        logger.info('Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    sendWebhookNotification, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, WEBHOOK_TIMEOUT_MS
}

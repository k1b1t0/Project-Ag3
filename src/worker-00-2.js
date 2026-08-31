const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const WEBHOOK_TIMEOUT_MS = 5000
const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

function buildResult(notification_id, isError, status, output) {
    return { notification_id, isError, status, output }
}

async function postWebhook(webhook_url, payload, notification_id) {
    return axios.post(webhook_url, payload, {
        timeout: WEBHOOK_TIMEOUT_MS,
        headers: { 'X-Notification-ID': notification_id }
    })
}

/**
 * @param {Object} job - { notification_id, webhook_url, payload, event_type }
 * @returns {Promise<Object>} result - { notification_id, isError, status, output }
 */
async function sendWebhookNotification(job) {
    const { notification_id, webhook_url, payload } = job

    for (let i = 1; i <= MAX_RETRIES; i++) {
        try {
            await postWebhook(webhook_url, payload, notification_id)
            return buildResult(notification_id, false, 'delivered', 'Webhook delivered successfully')
        } catch (error) {
            if (axios.isAxiosError(error) && error.response) {
                const status = error.response.status

                // Lỗi 4xx (trừ 429): dừng ngay
                if (status >= 400 && status < 500 && status !== 429) {
                    return buildResult(notification_id, true, 'rejected',
                        `Rejected by server: HTTP ${status}`)
                }

                // Lỗi 429 Rate Limit: sleep gấp đôi
                if (status === 429) {
                    if (i < MAX_RETRIES) await sleep(RETRY_DELAY_MS * i * 2)
                    continue
                }

                // Lỗi 5xx: retry bình thường
            }
            // Lỗi mạng hoặc timeout: retry
            if (i < MAX_RETRIES) await sleep(RETRY_DELAY_MS * i)
        }
    }

    return buildResult(notification_id, true, 'failed',
        'Webhook delivery failed after maximum retries')
}

async function startWorker() {
    const connection = await aqmp.connect(RABBITMQ_URL)
    const channel = await connection.createChannel()
    await channel.assertQueue(QUEUE_NAME, { durable: true })
    channel.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return
        const job = JSON.parse(msg.content.toString())
        const result = await sendWebhookNotification(job)
        console.log('>>> Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    sendWebhookNotification, postWebhook, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, WEBHOOK_TIMEOUT_MS
}

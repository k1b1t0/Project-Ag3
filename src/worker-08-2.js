const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const WEBHOOK_TIMEOUT_MS = 5000
const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {Object} job - { notification_id, webhook_url, payload, event_type }
 * @returns {Promise<Object>} result - { notification_id, isError, status, output }
 *   status: "delivered" | "failed" | "rejected"
 */
async function sendWebhookNotification(job) {
  // Thuc hien goi webhook voi retry, timeout, va xu ly cac loai loi
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const response = await axios.post(job.webhook_url, job.payload, {
        timeout: WEBHOOK_TIMEOUT_MS,
        headers: {
          'X-Notification-ID': job.notification_id,
          // them cac header khac neu can
        },
      })
      // Thanh cong
      return {
        notification_id: job.notification_id,
        isError: false,
        status: 'delivered',
        output: response.data,
      }
    } catch (error) {
      const status = error.response?.status
      // Loi 4xx (ngoai 429) -> tu truoc, tra ve rejected
      if (status >= 400 && status < 500 && status !== 429) {
        return {
          notification_id: job.notification_id,
          isError: true,
          status: 'rejected',
          output: status,
        }
      }
      // Neu la 429 hoac 5xx hoac khong co response (timeout, network) -> cho phep retry
      const baseDelay = RETRY_DELAY_MS * (attempt + 1)
      const sleepTime = status === 429 ? baseDelay * 2 : baseDelay
      await sleep(sleepTime)
    }
  }
  // Het cac lan thu va van khong thanh cong
  return {
    notification_id: job.notification_id,
    isError: true,
    status: 'failed',
    output: 'All retry attempts failed',
  }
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
    sendWebhookNotification, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, WEBHOOK_TIMEOUT_MS
}

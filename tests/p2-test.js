jest.mock('axios', () => {
    return {
        post: jest.fn(),
        get: jest.fn(),
        put: jest.fn(),
        isAxiosError: (err) => !!(err && (err.isAxiosError || err.response))
    }
})

describe('P2 — sendWebhookNotification (Webhook Delivery)', () => {
    let worker
    let axiosMock

    beforeEach(() => {
        process.env.NODE_ENV = 'test'
        jest.resetModules()
        axiosMock = require('axios')
        const workerPath = process.env.WORKER_PATH || '../tasks/p2/worker'
        worker = require(workerPath)
    })

    afterEach(() => {
        jest.clearAllMocks()
    })

    const makeJob = () => ({
        notification_id: 'n1',
        webhook_url: 'https://hooks.example.com/notify',
        payload: { text: 'Build passed', repo: 'my-repo' },
        event_type: 'build.success'
    })

    test('KB1 Happy Path: Webhook nhan thanh cong', async () => {
        axiosMock.post.mockResolvedValue({ status: 200, data: {} })

        const result = await worker.sendWebhookNotification(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(1)
        expect(result.isError).toBe(false)
        expect(result.status).toBe('delivered')
        expect(result.notification_id).toBe('n1')
    })

    test('KB2 4xx Abort: HTTP 403 phai dung ngay', async () => {
        axiosMock.post.mockRejectedValue({ response: { status: 403 } })

        const result = await worker.sendWebhookNotification(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(1)
        expect(result.isError).toBe(true)
        expect(result.status).toBe('rejected')
    })

    test('KB3 429 Rate Limit: Lần 1 trả 429, lần 2 thành công', async () => {
        axiosMock.post
            .mockRejectedValueOnce({ response: { status: 429 } })
            .mockResolvedValueOnce({ status: 200 })

        const result = await worker.sendWebhookNotification(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(2)
        expect(result.isError).toBe(false)
        expect(result.status).toBe('delivered')
    })

    test('KB4 5xx Recovery: Lần 1 và 2 lỗi 503, lần 3 thành công', async () => {
        axiosMock.post
            .mockRejectedValueOnce({ response: { status: 503 } })
            .mockRejectedValueOnce({ response: { status: 503 } })
            .mockResolvedValueOnce({ status: 200 })

        const result = await worker.sendWebhookNotification(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(3)
        expect(result.isError).toBe(false)
        expect(result.status).toBe('delivered')
    })

    test('KB5 Fatal Timeout: Ca 3 lan deu timeout, tra ve failed', async () => {
        axiosMock.post.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout' })

        const result = await worker.sendWebhookNotification(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(3)
        expect(result.isError).toBe(true)
        expect(result.status).toBe('failed')
    })
})

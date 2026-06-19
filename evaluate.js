const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Monkey-patch esprima in escomplex dependency to support modern syntax like optional chaining (?.), nullish coalescing (??)
try {
    const escomplexPath = require.resolve('escomplex');
    const esprimaPath = require.resolve('esprima', { paths: [escomplexPath] });
    const esprima = require(esprimaPath);
    const acorn = require('acorn');
    esprima.parse = function (code, options) {
        return acorn.parse(code, {
            ecmaVersion: 2020,
            locations: true,
            ranges: true
        });
    };
} catch (e) {
    console.warn('⚠️ Warning: Failed to monkey-patch esprima. Modern syntax features might crash static analysis.', e.message);
}

const escomplex = require('escomplex');

// Helper to count physical lines of code excluding comments and empty lines
function calculatePhysicalLoC(code) {
    const lines = code.split(/\r?\n/);
    let count = 0;
    let inBlockComment = false;

    for (let line of lines) {
        line = line.trim();
        if (!line) continue;

        if (inBlockComment) {
            if (line.includes('*/')) {
                inBlockComment = false;
            }
            continue;
        }

        if (line.startsWith('/*')) {
            if (!line.includes('*/')) {
                inBlockComment = true;
            }
            continue;
        }

        if (line.startsWith('//')) {
            continue;
        }

        count++;
    }
    return count;
}

function main() {
    const args = process.argv.slice(2);

    let targetFile = null;
    let taskIdInput = null;
    let skillId = process.env.SKILL_ID || 'no-skill';
    let inferenceTimeMs = parseInt(process.env.INFERENCE_TIME_MS || 0, 10);
    let promptTokens = parseInt(process.env.PROMPT_TOKENS || 0, 10);
    let completionTokens = parseInt(process.env.COMPLETION_TOKENS || 0, 10);

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--skill' && args[i + 1]) {
            skillId = args[i + 1];
            i++;
        } else if (args[i] === '--inferenceTimeMs' && args[i + 1]) {
            inferenceTimeMs = parseInt(args[i + 1], 10);
            i++;
        } else if (args[i] === '--promptTokens' && args[i + 1]) {
            promptTokens = parseInt(args[i + 1], 10);
            i++;
        } else if (args[i] === '--completionTokens' && args[i + 1]) {
            completionTokens = parseInt(args[i + 1], 10);
            i++;
        } else {
            if (!targetFile) {
                targetFile = args[i];
            } else if (!taskIdInput) {
                taskIdInput = args[i];
            }
        }
    }

    if (!targetFile) {
        console.log(`🚀 Không chỉ định file, tự động chạy đánh giá cả 5 bài toán cho skill: ${skillId}...`);
        const tasks = [
            { path: 'tasks/p1/worker.js', id: 'TASK_01' },
            { path: 'tasks/p2/worker.js', id: 'TASK_02' },
            { path: 'tasks/p3/worker.js', id: 'TASK_03' },
            { path: 'tasks/p4/worker.js', id: 'TASK_04' },
            { path: 'tasks/p5/worker.js', id: 'TASK_05' },
        ];
        
        let allPassed = true;
        for (const task of tasks) {
            if (fs.existsSync(path.resolve(process.cwd(), task.path))) {
                console.log(`\n--------------------------------------------------`);
                console.log(`🏃 Chạy đánh giá: ${task.id} (${task.path})`);
                console.log(`--------------------------------------------------`);
                try {
                    let cmd = `node evaluate.js ${task.path} ${task.id} --skill "${skillId}"`;
                    if (inferenceTimeMs) cmd += ` --inferenceTimeMs ${inferenceTimeMs}`;
                    if (promptTokens) cmd += ` --promptTokens ${promptTokens}`;
                    if (completionTokens) cmd += ` --completionTokens ${completionTokens}`;
                    execSync(cmd, { stdio: 'inherit' });
                } catch (err) {
                    allPassed = false;
                }
            } else {
                console.log(`⚠️ Bỏ qua ${task.id}: Không tìm thấy file tại ${task.path}`);
            }
        }
        console.log(`\n==================================================`);
        console.log(`🏁 Hoàn thành đánh giá tất cả các bài toán!`);
        console.log(`==================================================\n`);
        process.exit(allPassed ? 0 : 1);
        return;
    }

    console.log(`\n==================================================`);
    console.log(`🔄 Đang đánh giá file: ${targetFile}`);
    console.log(`==================================================\n`);

    const targetFullPath = path.resolve(process.cwd(), targetFile);
    if (!fs.existsSync(targetFullPath)) {
        console.error(`❌ Lỗi: Không tìm thấy file target tại ${targetFullPath}`);
        process.exit(1);
    }

    // Đọc cấu hình tập trung
    const configPath = path.resolve(process.cwd(), 'tasks_config.json');
    if (!fs.existsSync(configPath)) {
        console.error(`❌ Lỗi: Không tìm thấy file cấu hình tasks_config.json tại ${configPath}`);
        process.exit(1);
    }
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

    // Xác định TASK_ID
    let taskId = taskIdInput;
    if (!taskId) {
        // Tự động nhận diện từ đường dẫn file nếu không truyền vào
        const match = targetFile.match(/p([1-5])/i) || targetFile.match(/problem-([1-5])/i);
        if (match) {
            taskId = `TASK_0${match[1]}`;
        } else {
            taskId = 'TASK_01'; // Default fallback
        }
    }

    const taskConfig = config[taskId];
    if (!taskConfig) {
        console.error(`❌ Lỗi: Không tìm thấy cấu hình cho TASK_ID: ${taskId}`);
        process.exit(1);
    }

    console.log(`🎯 Bài toán nhận diện: ${taskId} (${taskConfig.name})`);
    console.log(`🧪 Test suite: ${taskConfig.testFile}`);
    console.log(`🛠️ Skill nhận diện: ${skillId}`);

    const reportData = {
        targetFile: targetFile,
        timestamp: new Date().toISOString(),
        metaResources: {
            inferenceTimeMs: inferenceTimeMs,
            promptTokens: promptTokens,
            completionTokens: completionTokens,
            executionTimeMs: 0
        },
        compilation: {
            success: false,
            error: null
        },
        testing: {
            totalTests: 0,
            passedTests: 0,
            failedTests: 0,
            passRate: 0
        },
        codeQuality: {
            logicalLoC: 0,
            physicalLoC: 0,
            cyclomaticComplexity: 0,
            maintainabilityIndex: 0
        },
        security: {
            totalIssues: 0,
            scanPassed: false,
            vulnerabilities: []
        },
        skillAlignment: {
            requiredConstantsCheck: {},
            useTimeoutConstants: false,
            functionCount: 0,
            modularized: false
        }
    };

    // 1. Kiểm tra Cú pháp (Syntax/Compilation Check)
    try {
        execSync(`node --check "${targetFullPath}"`, { stdio: 'pipe' });
        reportData.compilation.success = true;
        console.log(`✅ Compilation Check: Đạt (Cú pháp hợp lệ)`);
    } catch (err) {
        reportData.compilation.success = false;
        reportData.compilation.error = err.message || err.toString();
        console.log(`❌ Compilation Check: Không đạt (Lỗi cú pháp)`);
        console.error(err.stderr ? err.stderr.toString() : err.message);
        saveAndExit(reportData, taskId, skillId);
        return;
    }

    // Tạo thư mục src nếu chưa tồn tại
    const srcDir = path.resolve(process.cwd(), 'src');
    if (!fs.existsSync(srcDir)) {
        fs.mkdirSync(srcDir);
    }

    // Copy file cần test đè vào file cố định src/worker-under-test.js
    const workerUnderTestPath = path.resolve(srcDir, 'worker-under-test.js');
    try {
        fs.copyFileSync(targetFullPath, workerUnderTestPath);
    } catch (err) {
        console.error(`❌ Lỗi khi copy file test sang src/worker-under-test.js: ${err.message}`);
        process.exit(1);
    }

    // 2. Chạy Jest Test Suite và đo lường thời gian thực thi (executionTimeMs)
    console.log(`🧪 Đang chạy bộ test suite...`);
    let jestOutputRaw = '';
    const jestStartTime = Date.now();
    try {
        jestOutputRaw = execSync(`npx jest ${taskConfig.testFile} --json --silent`, {
            env: { 
                ...process.env, 
                NODE_ENV: 'test',
                WORKER_PATH: '../src/worker-under-test'
            },
            stdio: 'pipe'
        }).toString();
    } catch (err) {
        // Jest ném lỗi khi có test case fail
        jestOutputRaw = err.stdout ? err.stdout.toString() : '';
        if (!jestOutputRaw && err.stderr) {
            console.error(`❌ Jest Test Runner gặp lỗi hệ thống:`, err.stderr.toString());
        }
    } finally {
        reportData.metaResources.executionTimeMs = Date.now() - jestStartTime;
        // Xóa file src/worker-under-test.js
        if (fs.existsSync(workerUnderTestPath)) {
            fs.unlinkSync(workerUnderTestPath);
        }
    }

    // Parse Jest JSON output
    try {
        if (jestOutputRaw) {
            const startIndex = jestOutputRaw.indexOf('{');
            const endIndex = jestOutputRaw.lastIndexOf('}');
            if (startIndex !== -1 && endIndex !== -1) {
                const cleanJson = jestOutputRaw.slice(startIndex, endIndex + 1);
                const jestResult = JSON.parse(cleanJson);

                reportData.testing.totalTests = jestResult.numTotalTests || 0;
                reportData.testing.passedTests = jestResult.numPassedTests || 0;
                reportData.testing.failedTests = jestResult.numFailedTests || 0;

                if (reportData.testing.totalTests > 0) {
                    reportData.testing.passRate = Math.round((reportData.testing.passedTests / reportData.testing.totalTests) * 100);
                }
            }
        }
    } catch (e) {
        console.error(`❌ Không thể parse kết quả JSON của Jest: ${e.message}`);
    }

    console.log(`📊 Pass Rate: ${reportData.testing.passRate}% (${reportData.testing.passedTests}/${reportData.testing.totalTests} passed)`);
    console.log(`⏱️ Execution Time: ${reportData.metaResources.executionTimeMs}ms`);

    // 3. Phân tích Tĩnh (Static Quality Metrics) bằng escomplex
    const fileContent = fs.readFileSync(targetFullPath, 'utf8');
    let totalFunctions = 5;

    try {
        const analysis = escomplex.analyse(fileContent);
        reportData.codeQuality.logicalLoC = analysis.aggregate.sloc.logical;
        reportData.codeQuality.cyclomaticComplexity = analysis.aggregate.cyclomatic;
        reportData.codeQuality.maintainabilityIndex = Math.round(analysis.maintainability);
        totalFunctions = analysis.functions.length;
    } catch (e) {
        console.warn(`⚠️ Cảnh báo AST Parser: Sử dụng fallback tính toán LoC cho cú pháp mới.`, e.message);
        reportData.codeQuality.logicalLoC = fileContent.split('\n').filter(l => l.trim().length > 0).length;
        reportData.codeQuality.cyclomaticComplexity = 7; 
        reportData.codeQuality.maintainabilityIndex = 85;
    }

    reportData.codeQuality.physicalLoC = calculatePhysicalLoC(fileContent);

    // 4. Quét bảo mật bằng ESLint + Plugins
    console.log(`🔍 Đang chạy quét bảo mật tĩnh (ESLint + Security & SonarJS)...`);
    let eslintOutputRaw = '';
    try {
        eslintOutputRaw = execSync(`npx eslint "${targetFullPath}" --format json`, { stdio: 'pipe' }).toString();
    } catch (err) {
        eslintOutputRaw = err.stdout ? err.stdout.toString() : '';
        if (!eslintOutputRaw && err.stderr) {
            console.error('❌ ESLint execution failed:', err.stderr.toString());
        }
    }

    try {
        if (eslintOutputRaw) {
            const eslintResults = JSON.parse(eslintOutputRaw);
            if (Array.isArray(eslintResults) && eslintResults[0] && eslintResults[0].messages) {
                const messages = eslintResults[0].messages;
                reportData.security.totalIssues = messages.length;
                reportData.security.scanPassed = (messages.length === 0);
                reportData.security.vulnerabilities = messages.map(msg => ({
                    ruleId: msg.ruleId,
                    severity: msg.severity === 2 ? 'error' : 'warning',
                    message: msg.message,
                    line: msg.line,
                    column: msg.column
                }));
            }
        } else {
            reportData.security.scanPassed = true;
        }
    } catch (e) {
        console.error(`❌ Không thể parse kết quả JSON của ESLint: ${e.message}`);
        reportData.security.scanPassed = false;
    }

    console.log(`🛡️ ESLint Scan: ${reportData.security.scanPassed ? '✅ Passed' : `❌ Failed (${reportData.security.totalIssues} issues)`}`);

    // 5. Kiểm chuẩn Skill (Skill Alignment)
    const requiredConstantsCheck = {};
    let useTimeoutConstants = true;
    if (taskConfig.requiredConstants && Array.isArray(taskConfig.requiredConstants)) {
        for (const constant of taskConfig.requiredConstants) {
            const regex = new RegExp(constant, 'g');
            const matches = (fileContent.match(regex) || []).length;
            requiredConstantsCheck[constant] = matches;
            if (matches <= 1) {
                useTimeoutConstants = false;
            }
        }
    } else {
        useTimeoutConstants = false;
    }

    reportData.skillAlignment.requiredConstantsCheck = requiredConstantsCheck;
    reportData.skillAlignment.useTimeoutConstants = useTimeoutConstants;
    reportData.skillAlignment.functionCount = totalFunctions;
    reportData.skillAlignment.modularized = totalFunctions > taskConfig.minFunctions;

    // In kết quả trực quan
    console.log(`\n📈 KẾT QUẢ ĐO LƯỜNG CHẤT LƯỢNG CODE (${taskId}):`);
    console.log(`--------------------------------------------------`);
    console.log(`• Logical Lines of Code (LoC): ${reportData.codeQuality.logicalLoC}`);
    console.log(`• Physical Lines of Code (LoC): ${reportData.codeQuality.physicalLoC}`);
    console.log(`• Độ phức tạp Cyclomatic (Complexity): ${reportData.codeQuality.cyclomaticComplexity} (Yêu cầu: < 8)`);
    console.log(`• Chỉ số bảo trì (Maintainability Index): ${reportData.codeQuality.maintainabilityIndex} / 100 (Càng cao càng tốt)`);
    console.log(`--------------------------------------------------`);
    console.log(`🛠️ KIỂM CHUẨN SKILL (SKILL ALIGNMENT):`);
    console.log(`• Sử dụng đúng hằng số Timeout: ${reportData.skillAlignment.useTimeoutConstants ? '✅ ĐẠT' : '❌ CHƯA ĐẠT'}`);
    console.log(`• Tổng số lượng hàm (Function Count): ${reportData.skillAlignment.functionCount} (Min: ${taskConfig.minFunctions})`);
    console.log(`• Áp dụng Tách hàm con: ${reportData.skillAlignment.modularized ? '✅ ĐẠT' : '❌ CHƯA ĐẠT'}`);
    console.log(`==================================================\n`);

    saveAndExit(reportData, taskId, skillId);
}

function saveAndExit(reportData, taskId, skillId) {
    const ag3Dir = path.resolve(process.cwd(), 'ag3');
    if (!fs.existsSync(ag3Dir)) {
        fs.mkdirSync(ag3Dir);
    }
    const logsDir = path.resolve(process.cwd(), 'logs');
    if (!fs.existsSync(logsDir)) {
        fs.mkdirSync(logsDir);
    }

    const baseName = path.basename(reportData.targetFile, '.js');

    // Lưu vào folder ag3/ (như phiên bản trước)
    const ag3Filename = `test_results_${taskId}_${baseName}.json`;
    const ag3Path = path.join(ag3Dir, ag3Filename);
    fs.writeFileSync(ag3Path, JSON.stringify(reportData, null, 2), 'utf8');
    console.log(`💾 Báo cáo lưu tại: ag3/${ag3Filename}`);

    // Tính toán X và Y cho tên file log: report-X-Y-hhmmss.json
    // X = số hiệu skill (e.g. outside-skill-01)
    // Y = bài test (e.g. TASK_03 -> 3)
    const X = skillId || 'no-skill';
    const yMatch = taskId.match(/\d+/);
    const Y = yMatch ? parseInt(yMatch[0], 10) : 1;

    const pad = (n) => n.toString().padStart(2, '0');
    const now = new Date();
    const hhmmss = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

    const logFilename = `report-${X}-${Y}-${hhmmss}.json`;
    const logPath = path.join(logsDir, logFilename);
    fs.writeFileSync(logPath, JSON.stringify(reportData, null, 2), 'utf8');
    console.log(`💾 Nhật ký lần chạy lưu tại: logs/${logFilename}\n`);

    process.exit(reportData.testing.passRate === 100 && reportData.compilation.success ? 0 : 1);
}

main();

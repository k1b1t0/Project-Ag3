const fs = require('fs');
const path = require('path');

const LOGS_DIR = path.resolve(__dirname, '../logs');
const RESULT_DIR = path.resolve(__dirname, '../result');

// Create result directory if it doesn't exist
if (!fs.existsSync(RESULT_DIR)) {
    fs.mkdirSync(RESULT_DIR, { recursive: true });
}

// Find all report files
if (!fs.existsSync(LOGS_DIR)) {
    console.error(`❌ Logs directory not found at: ${LOGS_DIR}`);
    process.exit(1);
}

const files = fs.readdirSync(LOGS_DIR);
const reportFiles = files.filter(f => f.startsWith('report-') && f.endsWith('.json'));

console.log(`🔍 Found ${reportFiles.length} raw report files in logs/`);

// Group reports by Skill and Task, choosing the latest by filename timestamp
// Filename format: report-X-Y-hhmmss.json
const reportMap = {};

for (const file of reportFiles) {
    const parts = file.split('-');
    if (parts.length < 4) continue;
    const skill = parts[1]; // e.g. "01"
    const task = parts[2];  // e.g. "1"
    const key = `${skill}-${task}`;
    
    const filePath = path.join(LOGS_DIR, file);
    const stat = fs.statSync(filePath);
    
    if (!reportMap[key] || stat.mtimeMs > reportMap[key].mtimeMs) {
        reportMap[key] = {
            file,
            filePath,
            skill,
            task: parseInt(task, 10),
            mtimeMs: stat.mtimeMs
        };
    }
}

const skills = Array.from({ length: 13 }, (_, i) => String(i + 1).padStart(2, '0'));
const tasks = [1, 2, 3, 4, 5];
const taskNames = {
    1: 'AXIOS Timeout Config (TASK_01)',
    2: 'RabbitMQ Retry Backoff (TASK_02)',
    3: 'ETL Sync Pipeline (TASK_03)',
    4: 'Online Judge Polling (TASK_04)',
    5: 'CRM Upsert Sync (TASK_05)'
};

const processedData = {
    skills: {},
    taskDetails: {
        1: [],
        2: [],
        3: [],
        4: [],
        5: []
    },
    summaryTable: []
};

// Process each skill
for (const skill of skills) {
    processedData.skills[skill] = {
        skillId: skill,
        tasks: {},
        summary: {
            averagePassRate: 0,
            totalSolved: 0,
            totalCompileFailed: 0,
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            averageInferenceTimeMs: 0,
            averageMaintainability: 0,
            averageComplexity: 0
        }
    };

    let totalPassRate = 0;
    let validTasksCount = 0;
    let sumInferenceTime = 0;
    let sumMaintainability = 0;
    let sumComplexity = 0;

    for (const task of tasks) {
        const key = `${skill}-${task}`;
        const entry = reportMap[key];

        let taskData = {
            taskNum: task,
            taskName: taskNames[task],
            hasRun: false,
            compilationSuccess: false,
            passRate: 0,
            passedTests: 0,
            totalTests: 0,
            inferenceTimeMs: 0,
            promptTokens: 0,
            completionTokens: 0,
            executionTimeMs: 0,
            logicalLoC: 0,
            physicalLoC: 0,
            cyclomaticComplexity: 0,
            maintainabilityIndex: 0,
            securityIssues: 0,
            useTimeoutConstants: false,
            modularized: false,
            error: null
        };

        if (entry) {
            try {
                const rawJson = JSON.parse(fs.readFileSync(entry.filePath, 'utf8'));
                taskData.hasRun = true;
                taskData.compilationSuccess = rawJson.compilation.success;
                taskData.error = rawJson.compilation.error;
                
                if (rawJson.compilation.success) {
                    taskData.passRate = rawJson.testing.passRate;
                    taskData.passedTests = rawJson.testing.passedTests;
                    taskData.totalTests = rawJson.testing.totalTests;
                    
                    taskData.inferenceTimeMs = rawJson.metaResources.inferenceTimeMs || 0;
                    taskData.promptTokens = rawJson.metaResources.promptTokens || 0;
                    taskData.completionTokens = rawJson.metaResources.completionTokens || 0;
                    taskData.executionTimeMs = rawJson.metaResources.executionTimeMs || 0;
                    
                    taskData.logicalLoC = rawJson.codeQuality.logicalLoC || 0;
                    taskData.physicalLoC = rawJson.codeQuality.physicalLoC || 0;
                    taskData.cyclomaticComplexity = rawJson.codeQuality.cyclomaticComplexity || 0;
                    taskData.maintainabilityIndex = rawJson.codeQuality.maintainabilityIndex || 0;
                    
                    taskData.securityIssues = rawJson.security.totalIssues || 0;
                    taskData.useTimeoutConstants = rawJson.skillAlignment.useTimeoutConstants || false;
                    taskData.modularized = rawJson.skillAlignment.modularized || false;

                    // Accumulate for summary
                    totalPassRate += taskData.passRate;
                    if (taskData.passRate === 100) {
                        processedData.skills[skill].summary.totalSolved += 1;
                    }
                    sumInferenceTime += taskData.inferenceTimeMs;
                    sumMaintainability += taskData.maintainabilityIndex;
                    sumComplexity += taskData.cyclomaticComplexity;
                    
                    processedData.skills[skill].summary.totalPromptTokens += taskData.promptTokens;
                    processedData.skills[skill].summary.totalCompletionTokens += taskData.completionTokens;
                    validTasksCount += 1;
                } else {
                    processedData.skills[skill].summary.totalCompileFailed += 1;
                }
            } catch (err) {
                console.error(`❌ Error parsing report file ${entry.file}:`, err.message);
                taskData.error = 'Report JSON parse error: ' + err.message;
            }
        }

        processedData.skills[skill].tasks[task] = taskData;
        
        // Add to per-task details table
        processedData.taskDetails[task].push({
            skillId: skill,
            ...taskData
        });
    }

    // Compute summary averages
    if (validTasksCount > 0) {
        processedData.skills[skill].summary.averagePassRate = Math.round(totalPassRate / 5); // Average over all 5 tasks
        processedData.skills[skill].summary.averageInferenceTimeMs = Math.round(sumInferenceTime / validTasksCount);
        processedData.skills[skill].summary.averageMaintainability = Math.round(sumMaintainability / validTasksCount);
        processedData.skills[skill].summary.averageComplexity = Math.round(sumComplexity / validTasksCount);
    }
    
    // Add to summary table array for easier rendering
    processedData.summaryTable.push({
        skillId: skill,
        ...processedData.skills[skill].summary
    });
}

// Write the output as a data.js file
const outputJsPath = path.join(RESULT_DIR, 'data.js');
const fileContent = `// Automatically generated benchmark database. Do not edit manually.
const BENCHMARK_DATA = ${JSON.stringify(processedData, null, 2)};
if (typeof module !== 'undefined' && module.exports) {
    module.exports = BENCHMARK_DATA;
}
`;
fs.writeFileSync(outputJsPath, fileContent, 'utf8');

console.log(`📊 Benchmark data aggregated and saved to: ${outputJsPath}`);

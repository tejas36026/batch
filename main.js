

    const { Worker } = require('worker_threads');
    let anonymizerWorker;
    const { app,remote, ipcRenderer , BrowserWindow, ipcMain, globalShortcut, screen, clipboard, Notification, dialog } = require('electron');
    const nlp = require('compromise'); // <<< ADD THIS LINE
    const levenshtein = require('fast-levenshtein');
    const readline = require('readline');
    const { chain } = require('stream-chain');
    const { parser } = require('stream-json');
    const { streamArray } = require('stream-json/streamers/StreamArray');
    const { streamObject } = require('stream-json/streamers/StreamObject'); // <<< ADD THIS LINE

    const ExcelJS = require('exceljs');
    const { Transform } = require('stream'); // This is a built-in Node.js module
    const { autoUpdater } = require('electron-updater');
    const path = require('path');
    const fs = require('fs');
    const activeWin = require('active-win');
    const { GlobalKeyboardListener } = require('node-global-key-listener');
    let latestClipboardContext = null;
    const gotTheLock = app.requestSingleInstanceLock();
    const csv = require('csv-parser');
    const { createObjectCsvWriter } = require('csv-writer');
    const xlsx = require('xlsx');
    const { XMLParser, XMLBuilder } = require('fast-xml-parser');
    const stream = require('stream');
    const { promisify } = require('util');
    const pipeline = promisify(stream.pipeline);

    if (!gotTheLock) {
        app.quit();
    } else {
        app.on('second-instance', (event, commandLine, workingDirectory) => {
        // Someone tried to run a second instance, we should focus our window.
        if (controlWindow) {
            if (!controlWindow.isVisible()) {
            controlWindow.show();
            }
            if (controlWindow.isMinimized()) {
            controlWindow.restore();
            }
            controlWindow.focus();
        }
        });
    }
    

    // const log = require('electron-log');
    // log.transports.file.resolvePath = () => path.join(app.getPath('userData'), 'logs/main.log');
    // log.info('App starting...');

    // autoUpdater.logger = log; // Tell auto-updater to use our logger
    // autoUpdater.autoDownload = false; // IMPORTANT: We will trigger download manually
    // autoUpdater.autoInstallOnAppQuit = true;
    function sendUpdateMessage(message) {
        // log.info(message); // Always log the message
        if (controlWindow && !controlWindow.isDestroyed()) {
        // This is the correct way to talk to a window
        controlWindow.webContents.send('update-message', message);
        }
    }

    
    let globalEntityMap = new Map(); 
    let globalPersonCounter = 1;
    let globalCompanyCounter = 1;
    
    let sessionCounter = 1;
    const SESSION_COUNTER_FILE = path.join(app.getPath('userData'), 'session_counter.json');

    let currentSessionActivities = []; 
    let mainWindow;
    let controlWindow;
    let isTracking = false;
    let isInvisible = false;
    let trackingData = [];
    let sessionID = null; // <<< NEW: To track the current session
    let sessionData = [];
    let startTime = null;
    let nlpExtended;       // <<< ADD THIS LINE
    let keyListener;
    let customLexicon = {}; // <<< ADD THIS LINE



    /**
     * Loads custom names and companies and extends the compromise.nlp library's
     * internal dictionary. This pre-processes the data for fast lookups.
     */
    // const companiesFilePath = path.join(__dirname, 'companies_sorted.txt');
    const companiesFilePath = path.join(__dirname, 'companies.txt');

    // const companiesFileLines = fs.existsSync(path.join(__dirname, 'companies_sorted.txt')) ? 
    // fs.readFileSync(path.join(__dirname, 'companies_sorted.txt'), 'utf8').split('\n') : [];
    const companiesFileLines = fs.existsSync(path.join(__dirname, 'companies.txt')) ? 
    fs.readFileSync(path.join(__dirname, 'companies.txt'), 'utf8').split('\n') : [];



    let datasetSettings = {
        performComparison: false,
        useLargeDataset: false,
        useSmallDataset: true, // Change to true
        useMiniMode: true, // Change to true
        useExtraMode: true, // Change to true
        customEntries: [],
        workOnAllApps: true, // Change to true
        websiteFilters: []  
    };  

    let customCounter = 1;
    let companyCounter = 1; 
    let personCounter = 1;
    let otherCounters = {}; // For custom 'other' types

    let originalClipboardContent = '';
    let lastProcessedContent = '';
    let pasteToggle = false; // Toggle between original and processed content
    let isCurrentlyProcessing = false; // <<< ADD THIS LINE

    const DATASET_SETTINGS_FILE = path.join(app.getPath('userData'), 'dataset_settings.json');

    // Load companiessmall.txt
    const companiesSmallFilePath = path.join(__dirname, 'companiessmall.txt');
    const allTxtPath = path.join(__dirname, 'all.txt');

    const companiesSmallFileLines = fs.existsSync(companiesSmallFilePath) ? 
        fs.readFileSync(companiesSmallFilePath, 'utf8').split('\n') : [];

        // function loadDatasetSettings() {
        //     try {
        //         if (fs.existsSync(DATASET_SETTINGS_FILE)) {
                    
        //             const settings = JSON.parse(fs.readFileSync(DATASET_SETTINGS_FILE));
        //             datasetSettings = {
        //                 performComparison: settings.performComparison !== undefined ? settings.performComparison : true, // <<< ADD THIS LINE
        //                 useLargeDataset: settings.useLargeDataset !== undefined ? settings.useLargeDataset : true,
        //                 useSmallDataset: settings.useSmallDataset !== undefined ? settings.useSmallDataset : false,
        //                 useMiniMode: settings.useMiniMode !== undefined ? settings.useMiniMode : false, // <<< ADD THIS LINE
        //                 useExtraMode: settings.useExtraMode !== undefined ? settings.useExtraMode : false, // <<< ADD THIS LINE
        //                 useDeepScan: settings.useDeepScan !== undefined ? settings.useDeepScan : false,

        //                 customEntries: settings.customEntries || [],
        //                 workOnAllApps: settings.workOnAllApps === true, 
        //                 websiteFilters: settings.websiteFilters || []  
        //             };
        //             // console.log('📂 Dataset settings loaded:', datasetSettings);
        //         }
        //     } catch (error) {
        //         // console.error('Error loading dataset settings:', error);
        //     }

        // }


        function loadDatasetSettings() {
            try {
                //console.log('settings.workOnAllApps :>> ', settings.workOnAllApps);
                if (fs.existsSync(DATASET_SETTINGS_FILE)) {
                    const settings = JSON.parse(fs.readFileSync(DATASET_SETTINGS_FILE));
                    datasetSettings = {
                        performComparison: settings.performComparison !== undefined ? settings.performComparison : true,
                        useLargeDataset: settings.useLargeDataset !== undefined ? settings.useLargeDataset : false,
                        useSmallDataset: true, // Default to true
                        useMiniMode:  true, // Default to true
                        useExtraMode:  true, // Default to true
                        useDeepScan: settings.useDeepScan !== undefined ? settings.useDeepScan : true, // Default to true
                        customEntries: settings.customEntries || [],
                        workOnAllApps: settings.workOnAllApps !== undefined ? settings.workOnAllApps : true, // Default to true
                        websiteFilters: settings.websiteFilters || []  
                    };
                } else {
                    // Set default values if no settings file exists
                    datasetSettings = {
                        performComparison: true,
                        useLargeDataset: true,
                        useSmallDataset: true,
                        useMiniMode: true,
                        useExtraMode: true,
                        useDeepScan: true,
                        customEntries: [],
                        workOnAllApps: true,
                        websiteFilters: []
                    };
                    saveDatasetSettings(); // Save the defaults
                }
            } catch (error) {
                // console.error('Error loading dataset settings:', error);
            }
        }

        

        function saveDatasetSettings() {
            try {
                fs.writeFileSync(DATASET_SETTINGS_FILE, JSON.stringify(datasetSettings, null, 2));
            } catch (error) {
                // console.error('Error saving dataset settings:', error);
            }
        }
        

        
        // ipcMain.handle('save-dataset-settings', (event, settings) => {
        //     datasetSettings = settings;
        //     saveDatasetSettings();
        //     return { success: true };
        // });
        

        async function anonymizeTextEnhanced(originalText) {
            const context = await getCurrentContext(); 
        
            let processedText = originalText;
            let replacements = [];
            const result = {
                processedText: originalText,
                replacements: [],
                unmatchedOrganizations: [] // Add this array to store unmatched orgs
            };
            // console.log(`[DEBUG] Current dataset settings:`, datasetSettings);
            // console.log(`[DEBUG] Active window context:`, context);
        
            if (!shouldProcessCurrentWindow(context)) {
                // console.log('[DEBUG] Function stopped by shouldProcessCurrentWindow filter.');

                return originalText;
            }
            // console.log('[DEBUG] Window context passed filter check.');

            if (!originalText || typeof originalText !== 'string') {
                result.processedText = '';
                return result;
            }
        
                // STAGE 1: Custom entries processing (highest priority)
            datasetSettings.customEntries.forEach(entry => {
                
                // const regex = new RegExp(`\\b${entry.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
                const regex = new RegExp(`\\b${entry.text.replace(/[{}()\[\]]/g, '').replace(/[.*+?^${}|\\]/g, '\\$&')}\\b`, 'gi');
                result.processedText = result.processedText.replace(regex, (match) => {
                    let placeholder;
                    if (entry.type === 'company') {
                        placeholder = `companylabel_${customCounter++}`;
                    } else if (entry.type === 'person') {
                        placeholder = `personlabel_${customCounter++}`;
                    } else { // 'other' type
                        if (!otherCounters[entry.label]) otherCounters[entry.label] = 1;
                        placeholder = `${entry.label}label_${otherCounters[entry.label]++}`;
                    }
                    // Log this replacement
                    result.replacements.push({ original: match, replacement: placeholder });
                    return placeholder;
                });
        
                
                
                
                
                const matches = processedText.match(regex);
                
                if (matches) {
                    matches.forEach(match => {
                        let placeholder;
                        if (entry.type === 'company') {
                            placeholder = `companylabel_${customCounter++}`;
                        } else if (entry.type === 'person') {
                            placeholder = `personlabel_${customCounter++}`;
                        } else if (entry.type === 'other') {
                            if (!otherCounters[entry.label]) {
                                otherCounters[entry.label] = 1;
                            }
                            placeholder = `${entry.label}label_${otherCounters[entry.label]++}`;
                        }
                        
                        replacements.push({ original: match, replacement: placeholder });
                        processedText = processedText.replace(new RegExp(`\\b${match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), placeholder);
                    });
                }
            });
        
            // STAGE 2: NLP Processing (if enabled)
            if (datasetSettings.useLargeDataset || datasetSettings.useSmallDataset) {
                // const doc = nlp(processedText);
                const doc = nlp(result.processedText);
                // console.log('[DEBUG] NLP processing block has started.');
                const organizations = doc.organizations().out('array');
        
                // ADD THIS LOG:
                // console.log('[WORKER] NLP detected organizations:', organizations);
                const potentialCompanies = organizations;

                // Process organizations
                doc.organizations().out('array').forEach(originalNlpResult => {
                    organizations.forEach(company => {
                        if (company.length < 3 || globalEntityMap.has(company)) {
                            return;
                        }

                        if (/\s(inc|ltd|llc|limited|group)\.?$/i.test(company)) {
                            globalEntityMap.set(company, `company_${globalCompanyCounter++}_suffix`);
                            return; // Skip the file check and move to the next potential company
                        }

                        const SIMILARITY_THRESHOLD = company.trim().split(/\s+/).length === 1 ? 1.0 : 0.65;

                        const detectedCompany = nlp(company).normalize('heavy').nouns().toSingular().out('text');
                        //console.log('detectedCompany :>> ', detectedCompany);
                        let bestMatch = { index: -1, score: 0 };

                        const datasetToUse = datasetSettings.performComparison ? [...(datasetSettings.useLargeDataset ? companiesFileLines : []), ...(datasetSettings.useSmallDataset ? companiesSmallFileLines : [])] : [];

                        datasetToUse.forEach((fileLine, index) => {
                            // const variations = fileLine.split(',').map(v => v.trim().toLowerCase());
                            const variations = fileLine.split(',').map(v => nlp(v).normalize('heavy').nouns().toSingular().out('text'));
                            if (variations.length === 0 || variations[0] === '') return;
                            for (const variant of variations) {
                                if (variant.length === 0) continue;
                                const distance = levenshtein.get(detectedCompany, variant);
                                const similarity = 1 - (distance / Math.max(detectedCompany.length, variant.length));
        
                                if (similarity > bestMatch.score) {
                                    bestMatch = { index: index, score: similarity, dataset: datasetSettings.useLargeDataset && index < companiesFileLines.length ? 'large' : 'small' };
                                    
                                }
                            }
                        });
                        if (bestMatch.score >= SIMILARITY_THRESHOLD) {
                            const sourceLines = bestMatch.dataset === 'large' ? companiesFileLines : companiesSmallFileLines;
                            const actualIndex = (datasetSettings.useLargeDataset && bestMatch.dataset === 'small') ? bestMatch.index - companiesFileLines.length : bestMatch.index;
                            // const actualIndex = bestMatch.dataset === 'large' ? bestMatch.index : bestMatch.index - companiesFileLines.length;
                            // const fullMatchingLine = sourceLines[actualIndex]?.trim();
                            const fullMatchingLine = datasetToUse[bestMatch.index]?.trim();

                            const canonicalCompanyName = fullMatchingLine?.split(',')[0].trim();
                            if (canonicalCompanyName && (company.length / canonicalCompanyName.length) >= 0.5) {
                                const companyLineNumber = bestMatch.index + 1;
                                //console.log("111111111111111");
                                globalEntityMap.set(company, `company_${globalCompanyCounter++}_line${companyLineNumber}_${canonicalCompanyName}`);
                            }
        
        
                            if (canonicalCompanyName && (company.length / canonicalCompanyName.length) >= 0.5) {
                                const companyLineNumber = actualIndex + 1;
                                //console.log("2222222222222");

                                globalEntityMap.set(company, `company_${globalCompanyCounter++}_line${companyLineNumber}_${canonicalCompanyName}`);
                                // globalEntityMap.set(company, `company_${globalCompanyCounter++}`);

                                // console.log(`[DEBUG] SUCCESS! Matched "${company}" to "${canonicalCompanyName}"`);

                            }
                        }
                        else { result.unmatchedOrganizations.push(company); }

                    });
                });
        
                // Process people
                doc.people().out('array').forEach(name => {
                    if (!globalEntityMap.has(name)) {
                        const normalizedName = nlp(name).normalize('heavy').nouns().toSingular().out('text');
                    //console.log('normalizedName :>> ', normalizedName);
                        const nameLineNumber = namesFileLines.findIndex(line =>
                            // Normalize the name from the file list before comparing
                            nlp(line).normalize('heavy').nouns().toSingular().out('text') === normalizedName
                        ) + 1;
                
        //console.log('nameLineNumber :>> ', nameLineNumber);
                        if (nameLineNumber > 0) {
                            //console.log("333333333333333");

                            globalEntityMap.set(name, `person_${globalPersonCounter++}_line${nameLineNumber}`);
                        }
                    }
                });
            }
        
            // STAGE 3: Apply NLP replacements
            const sortedEntities = Array.from(globalEntityMap.keys()).sort((a, b) => b.length - a.length);
            
            for (const entity of sortedEntities) {
                const placeholder = globalEntityMap.get(entity);
                const escapedEntity = entity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`(?<!company_\\d+_line\\d+[^\\s]*)\\b${escapedEntity}\\b(?!-)`, 'gi');
        
                // Use the callback version of .replace() to capture the match
                result.processedText = result.processedText.replace(regex, (match) => {
                    // Add the found match to our replacements array
                    result.replacements.push({ original: match, replacement: placeholder });
                    // Return the placeholder to complete the replacement
                    return placeholder;
                });
            }
        
            // console.log('[DEBUG] Final result to be sent:', result);

            return result;

        }
        


    const namesFileLines = fs.existsSync(path.join(__dirname, 'names_english_last_names_only.txt')) ? fs.readFileSync(path.join(__dirname, 'names_english_last_names_only.txt'), 'utf8').split('\n') : [];
    const forbiddenWords = new Set(fs.existsSync(allTxtPath) ? fs.readFileSync(allTxtPath, 'utf8').split('\n').map(w => w.trim().toLowerCase()).filter(Boolean) : []);


    let filterApps = false; // Flag to enable app-based filtering
    let filterWindowTitle = false; // Flag to enable window title-based filtering

    const DATA_DIR = path.join(__dirname, 'data');

    // Include/Exclude lists
    let includeList = [];
    let excludeList = [];

    try {
        if (!fs.existsSync(DATA_DIR)) {
            fs.mkdirSync(DATA_DIR, { recursive: true });
        }
    } catch (error) {
        // console.error('Error creating data directory:', error);
    }

    ipcMain.handle('get-app-version', () => {
        return app.getVersion();
    });
    
    const SESSIONS_DIR = path.join(app.getPath('userData'), 'sessions');
    try {
        if (!fs.existsSync(SESSIONS_DIR)) {
            fs.mkdirSync(SESSIONS_DIR, { recursive: true });
        }
    } catch (error) {
        // console.error('Error creating sessions directory:', error);
    }


    function loadFilterLists() {
        try {
            // Look for filter files in the root directory (where your main.js is)
            const filterFilePath = path.join(__dirname, 'include.txt');
            const excludeFilePath = path.join(__dirname, 'exclude.txt');
            const configFilePath = path.join(__dirname, 'filter_config.json');

            // // // // // // console.log('Looking for filter files at:');
            // // // // // console.log('  include.txt:', filterFilePath);
            // // // // // console.log('  exclude.txt:', excludeFilePath);
            // // // // // console.log('  config:', configFilePath);

            // Create filter files if they don't exist
            if (!fs.existsSync(filterFilePath)) {
                fs.writeFileSync(filterFilePath, '# Add keywords here (one per line) to track ONLY apps/windows containing them.\n# Examples: word, .docx, docs, plagiarismcheck.org, turnitin\nword\n.docx\ndocs\nplagiarismcheck.org\nturnitin\n');
                // // // console.log('Created include.txt with default content');
            }
            if (!fs.existsSync(excludeFilePath)) {
                fs.writeFileSync(excludeFilePath, '# Add keywords here (one per line) to IGNORE any app/window containing them.\n# Examples: chrome, firefox, notepad\n');
                // // // console.log('Created exclude.txt with default content');
            }
            // Create config file if it doesn't exist
            if (!fs.existsSync(configFilePath)) {
                const defaultConfig = {
                    filterApps: true,
                    filterWindowTitle: true
                };
                fs.writeFileSync(configFilePath, JSON.stringify(defaultConfig, null, 2));
                // // // console.log('Created filter_config.json with default settings');
            }
            // Load configuration flags
            const config = JSON.parse(fs.readFileSync(configFilePath, 'utf-8'));
            filterApps = config.filterApps || false;
            filterWindowTitle = config.filterWindowTitle || false;
            // Load include list
            const includeContent = fs.readFileSync(filterFilePath, 'utf-8');
            includeList = includeContent
                .split('\n')
                .map(line => line.trim())
                .filter(line => line && !line.startsWith('#'))
                .map(keyword => keyword.toLowerCase());

            // Load exclude list
            const excludeContent = fs.readFileSync(excludeFilePath, 'utf-8');
            excludeList = excludeContent
                .split('\n')
                .map(line => line.trim())
                .filter(line => line && !line.startsWith('#'))
                .map(keyword => keyword.toLowerCase());

            // // // console.log('✅ Filter configuration loaded:');
            // // // console.log(`   -> Filter Apps: ${filterApps}`);
            // // // console.log(`   -> Filter Window Titles: ${filterWindowTitle}`);
            // // // console.log(`   -> Include List (${includeList.length}):`, includeList);
            // // // console.log(`   -> Exclude List (${excludeList.length}):`, excludeList);

            // Show what was actually read from files
            if (includeList.length === 0) {
                // // // console.log('⚠️  Include list is empty. Check your include.txt file content.');
                // // // console.log('   Current include.txt content:');
                // // // console.log('   ', fs.readFileSync(filterFilePath, 'utf-8').replace(/\n/g, '\\n'));
            }

        } catch (error) {
            console.error('Error loading filter lists:', error);
            includeList = [];
            excludeList = [];
            filterApps = false;
            filterWindowTitle = false;
        }
    }



    ipcMain.handle('trigger-print', async (event) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            try {
                // Tell the dashboard window to start its printing process
                mainWindow.webContents.send('start-printing-view');
                return { success: true };
            } catch (error) {
                console.error("Failed to trigger print:", error);
                return { success: false };
            }
        }
        return { success: false, message: "Dashboard window not found." };
    });

    /**
     * Anonymizes text by replacing people and organizations with placeholders.
     * @param {string} originalText The text to process.
     * @returns {string} The anonymized text.
     */



    function loadCustomLexicon() {
        try {
            // // // console.log('Loading custom lexicon...');
            const customCompaniesPath = path.join(__dirname, 'companies.txt');
            const customNamesPath = path.join(__dirname, 'names_english_last_names_only.txt');
            
            let lexicon = {};

            // --- Process Companies File First (for priority) ---
            if (fs.existsSync(customCompaniesPath)) {
                
                const companies = fs.readFileSync(customCompaniesPath, 'utf8').split('\n');
                for (const company of companies) {
                    const trimmedCompany = company.trim().toLowerCase();
                    if (trimmedCompany.length >= 4) {  
                        lexicon[trimmedCompany] = 'Organization';
                    }
                }
            } else {
                // console..warn('⚠️  companies_sorted.txt not found. Skipping.');
            }

            // --- Process Names File ---
            if (fs.existsSync(customNamesPath)) {
                const names = fs.readFileSync(customNamesPath, 'utf8').split('\n');
                for (const name of names) {
                    const trimmedName = name.trim().toLowerCase();
                    // Important: Do not overwrite an existing company name with a person's name
                    if (trimmedName.length > 2 && !lexicon[trimmedName]) {
                        lexicon[trimmedName] = 'Person';
                    }
                }
            } else {
                // console.warn('⚠️  names_english_last_names_only.txt not found. Skipping.');
            }
            
            if (Object.keys(lexicon).length > 0) {
                // --- CRITICAL FIX: Use the correct nlp.extend() method ---
                // This directly modifies the main 'nlp' object with our custom words.
                nlp.extend({ words: lexicon });
                // // // // console.log(`✅ Custom lexicon loaded. NLP library extended with ${Object.keys(lexicon).length} entries.`);
            } else {
                // // // // console.log('No custom lexicon entries found. Using standard NLP library.');
            }

        } catch (error) {
            // console.error('❌ Error loading custom lexicon:', error);
        }
    }

    // function anonymizeText(originalText) {
    //     if (!originalText || typeof originalText !== 'string') {
    //         return '';
    //     }
        
    //     if (originalText.length > 50000) {
    //         // console.warn('Pasted text is very long, skipping anonymization to prevent freezing.');
    //         return originalText;
    //     }

    //     // const entityMap = new Map();
    //     let personCounter = 1;
    //     let companyCounter = 1;

    //     // Now we can just use the main 'nlp' object, because loadCustomLexicon() has already extended it.
    //     const doc = nlp(originalText);
    //     const lines = originalText.split('\n');

    //     // --- PRIORITY 1: Organizations (Companies) ---
    //     // This will now correctly identify "Amazon", "Apple", "Microsoft", etc.,
    //     // because they have been added to the library's dictionary.

    // //     doc.organizations().out('array').forEach(company => {
    // //         // // console.log(`---> Checking NLP result against file: "${company}"`); // <<< ADD THIS LINE

    // //         if (!globalEntityMap.has(company)) {
    // //             // Find exact match in companies file (case insensitive)
    // //             // const companyLineNumber = companiesFileLines.findIndex(line => 
    // //             //     line.trim().toLowerCase().includes(company.toLowerCase())
    // //             // ) + 1;
    // //     // --- NEW: Use Levenshtein distance to find the BEST match ---
    // // const SIMILARITY_THRESHOLD = 0.75; // <-- Adjust this value (0.0 to 1.0) if needed

    // // const detectedCompany = company.trim().toLowerCase();
    // // let bestMatch = { index: -1, score: 0 };

    // // companiesFileLines.forEach((fileLine, index) => {
    // //     const cleanFileLine = fileLine.trim().toLowerCase();
    // //     if (cleanFileLine.length === 0) return;

    // //     // Calculate edit distance
    // //     const distance = levenshtein.get(detectedCompany, cleanFileLine);
        
    // //     // Normalize to a 0-1 similarity score
    // //     const similarity = 1 - (distance / Math.max(detectedCompany.length, cleanFileLine.length));

    // //     // If this match is better than the best one we've found so far...
    // //     if (similarity > bestMatch.score) {
    // //         bestMatch = { index: index, score: similarity };
    // //     }
    // // });

    // // // Only accept the match if it's above our quality threshold
    // // if (bestMatch.score >= SIMILARITY_THRESHOLD) {
    // //     const companyLineNumber = bestMatch.index + 1;
    // //     const originalCompanyText = companiesFileLines[bestMatch.index].trim();
    // //     globalEntityMap.set(company, `company_${globalCompanyCounter++}_line${companyLineNumber}_${originalCompanyText}`);
    // //     // globalEntityMap.set(company, `company_${globalCompanyCounter++}`);

    // // }
    // //             // entityMap.set(company, `company_${companyCounter++}${companyLineNumber > 0 ? '_line' + companyLineNumber : ''}`);
    // //         }
    // //     });
        

    // doc.organizations().out('array').forEach(originalNlpResult => {
    //     // 1. CLEAN the messy NLP string. Remove junk, and replace dividers like '&' with commas.
    //     const cleanedString = originalNlpResult
    //         .replace(/\(.*\)/g, '')   // Remove anything in parentheses, e.g., "(Media)"
    //         .replace(/[,.&]/g, ',')   // Replace commas, periods, and ampersands with a standard separator
    //         .replace(/,+/g, ',')      // Ensure no double commas
    //         .trim();

    //     // 2. SPLIT the cleaned string into individual potential company names.
    //     const potentialCompanies = cleanedString.split(',').map(name => name.trim());

    //     // 3. PROCESS EACH potential company individually.
    //     potentialCompanies.forEach(company => {
    //         // Skip empty strings or anything too short to be a company name.
    //         if (company.length < 3 || globalEntityMap.has(company)) {
    //             return;
    //         }

    //         // // console.log(`---> Checking CLEANED candidate: "${company}"`); // A better log message

    //         // --- Now we run the Levenshtein logic on the CLEAN company name ---
    //         // const SIMILARITY_THRESHOLD = 0.85;
    //         // const SIMILARITY_THRESHOLD = company.trim().split(/\s+/).length === 1 ? 1.0 : 0.75;
    //         const SIMILARITY_THRESHOLD = company.trim().split(/\s+/).length === 1 ? 1.0 : 0.6;

    //         const detectedCompany = company.toLowerCase();
    //         // // console.log('detectedCompany :>> ', detectedCompany);
    //         let bestMatch = { index: -1, score: 0 };

    //         companiesFileLines.forEach((fileLine, index) => {
    //             const variations = fileLine.split(',').map(v => v.trim().toLowerCase());
    //             if (variations.length === 0 || variations[0] === '') return;

    //             for (const variant of variations) {
    //                 if (variant.length === 0) continue;
    //                 const distance = levenshtein.get(detectedCompany, variant);
    //                 const similarity = 1 - (distance / Math.max(detectedCompany.length, variant.length));

    //                 if (similarity > bestMatch.score) {
    //                     bestMatch = { index: index, score: similarity };
    //                 }
    //             }
    //         });

    //         // If a high-quality match was found...
    //         // if ( (company.trim().split(/\s+/).length > 1 && bestMatch.score >= SIMILARITY_THRESHOLD) || (bestMatch.score === 1.0) ) {

    //         if (bestMatch.score >= SIMILARITY_THRESHOLD) {
    //             // ...now perform the crucial length validation check.
    //             const fullMatchingLine = companiesFileLines[bestMatch.index].trim();
    //             const canonicalCompanyName = fullMatchingLine.split(',')[0].trim();
            
    //             // The detected company must be at least 50% of the length of the official company_5_line273704_company name.
    //             const LENGTH_RATIO_THRESHOLD = 0.5;
            
    //             if ( (company.length / canonicalCompanyName.length) >= LENGTH_RATIO_THRESHOLD ) {
    //                 const companyLineNumber = bestMatch.index + 1;
    //                 // The match is valid, create the placeholder.
    //                 globalEntityMap.set(company, `company_${globalCompanyCounter++}_line${companyLineNumber}_${canonicalCompanyName}`);
    //             }
    //         }
            
    //     });
    // });


    //     // a name already classed as a company (like "Chase") from being overridden.
    //     doc.people().out('array').forEach(name => {
    //         if (!globalEntityMap.has(name)) {
    //             // Find the line number for the person's name in your file
    //             const nameLineNumber = namesFileLines.findIndex(line => 
    //                 line.trim().toLowerCase() === name.toLowerCase()
    //             ) + 1;

        
    //             if (nameLineNumber > 0) {
    //                 globalEntityMap.set(name, `person_${globalPersonCounter++}_line${nameLineNumber}`);
    //             }
    //         }
    //     });
    //     const inputWords = originalText.toLowerCase().split(/\s+/);
    
    //     let processedText = originalText;

    //     const sortedEntities = Array.from(globalEntityMap.keys()).sort((a, b) => b.length - a.length);

        
    //     for (const entity of sortedEntities) {
    //         const placeholder = globalEntityMap.get(entity);
    //         const escapedEntity = entity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    //         // Add negative lookbehind to prevent replacing already replaced text
    //         processedText = processedText.replace(new RegExp(`(?<!company_\\d+_line\\d+[^\\s]*)\\b${escapedEntity}\\b(?!-)`, 'gi'), placeholder);
    //     }
        
    //     return processedText;

    // }


    // Add new IPC handlers for dataset management
    ipcMain.handle('get-dataset-settings', () => {
        return datasetSettings;
    });

    ipcMain.handle('save-dataset-settings', (event, settings) => {
        // // console.log('📝 Updating dataset settings:', settings);
        datasetSettings = settings;
        saveDatasetSettings();
        
        // Reset counters when settings change significantly
        if (JSON.stringify(settings.customEntries) !== JSON.stringify(datasetSettings.customEntries)) {
            customCounter = 1;
            otherCounters = {};
            // // console.log('🔄 Reset custom counters due to settings change');
        }
        
        return { success: true };
    });


    function resetEntityMapping() {
        globalEntityMap.clear();
        globalPersonCounter = 1;
        globalCompanyCounter = 1;
        customCounter = 1;
        otherCounters = {};
        // // console.log('Entity mapping reset - all entities will get new placeholders');
    }
    ipcMain.handle('reset-entity-mapping', () => {
        resetEntityMapping();
        return { success: true };
    });



    const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');


    // async function loadSettings() {
        
    //     try {
    //         if (fs.existsSync(SETTINGS_FILE)) {
    //             const settings = JSON.parse(fs.readFileSync(SETTINGS_FILE));
    //             includeList = settings.includeList || [];
    //             excludeList = settings.excludeList || [];
    //         }
    //     } catch (error) {
    //         // console.error('Error loading settings:', error);
    //     }
    // }
    async function loadSettings() {
        const settings = await ipcRenderer.invoke('get-dataset-settings');
        
        if (settings) {
            // Force these checkboxes to be checked regardless of saved settings
            largeDatasetCheck.checked = true;
            smallDatasetCheck.checked = true;
            miniModeCheck.checked = true;
            extraModeCheck.checked = true;
            allAppsCheck.checked = true;
            deepScanCheck.checked = true;
            
            // Only load custom entries and website filters from saved settings
            customEntries = settings.customEntries || [];
            websiteFilters = settings.websiteFilters || [];

            updateCustomList();
            updateWebsiteList();
            
            // Save the forced settings back to main process
            saveSettings();
        }
    }

    function saveSettings() {
    try {
        const settings = { includeList, excludeList };
        fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
    } catch (error) {
        // console.error('Error saving settings:', error);
    }
    }

    function loadSessionCounter() {
        try {
            if (fs.existsSync(SESSION_COUNTER_FILE)) {
                const data = JSON.parse(fs.readFileSync(SESSION_COUNTER_FILE));
                sessionCounter = data.counter || 1;
            }
        } catch (error) {
            // console.error('Error loading session counter:', error);
            sessionCounter = 1;
        }
    }

    ipcMain.handle('print-request', async (event, action) => {
        // // // // // console.log(`Routing print request from controls dropdown. Action: ${action}`);

        // --- LOGIC FOR 'Print Last Session' ---
        if (action === 'last') {
            try {
                // Find the most recent session file
                const sessionFiles = fs.readdirSync(SESSIONS_DIR).filter(file => file.endsWith('.json'));
                if (sessionFiles.length === 0) {
                    // // // // // // console.log('No sessions found to print.');
                    new Notification({ title: 'Print Failed', body: 'No saved sessions were found.' }).show();
                    return { success: false, message: 'No saved sessions were found.' };
                }

                sessionFiles.sort((a, b) => {
                    const timeA = parseInt(a.split('_').pop().replace('.json', ''), 10);
                    const timeB = parseInt(b.split('_').pop().replace('.json', ''), 10);
                    return timeB - timeA; // Sort descending to get the latest
                });

                const lastSessionId = sessionFiles[0];
                // // // // // // console.log(`Located last session to print: ${lastSessionId}`);

                // Ensure dashboard window is open
                if (!mainWindow || mainWindow.isDestroyed()) {
                    createMainWindow();
                    await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
                }

                // Load session data and send it to the dashboard for printing
                const sessionFilePath = path.join(SESSIONS_DIR, lastSessionId);
                const sessionDataToPrint = JSON.parse(fs.readFileSync(sessionFilePath));

                mainWindow.show();
                mainWindow.webContents.send('generate-report', sessionDataToPrint);
                
                // Wait for dashboard to confirm it has rendered the report
                await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));

                // Tell the dashboard to trigger the print dialog
                mainWindow.webContents.send('trigger-pdf-generation');
                return { success: true };

            } catch (error) {
                // console.error('Error handling "print last" action:', error);
                return { success: false, message: 'Failed to print the last session.' };
            }
        }

        // --- LOGIC FOR 'Choose Session' ---
        if (action === 'choose') {
            try {
                // Simply show the dashboard window, which already lists all sessions
                if (!mainWindow || mainWindow.isDestroyed()) {
                    createMainWindow();
                }
                mainWindow.show();
                mainWindow.focus(); // Bring window to the front
                return { success: true, message: 'Dashboard shown for session selection.' };
            } catch (error) {
                // console.error('Error handling "choose session" action:', error);
                return { success: false, message: 'Could not show dashboard.' };
            }
        }

        // Fallback for any unknown action
        // console.warn(`Unknown print-request action received: ${action}`);
        return { success: false, message: `Unknown action: ${action}` };
    });

    // This handler generates and prints a summary of apps with actual text activity.
    ipcMain.handle('print-text-app-summary', async () => {
        // // // // // // // console.log('Generating filtered app summary report for printing...');
        try {
            // Ensure the dashboard window exists to display the report.
            if (!mainWindow || mainWindow.isDestroyed()) {
                createMainWindow();
                await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
            }

            const allSessionFiles = fs.readdirSync(SESSIONS_DIR).filter(file => file.endsWith('.json'));
            if (allSessionFiles.length === 0) {
                new Notification({ title: 'No Data', body: 'There are no saved sessions to generate a report from.' }).show();
                return { success: false, message: 'No sessions found.' };
            }

            // Object to hold the summary data for apps with text.
            const appTextSummary = {};

            // Process every session file to gather data.
            allSessionFiles.forEach(file => {
                const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, file)));
                if (!sessionData || !sessionData.activities) return;

                sessionData.activities.forEach(activity => {
                    // We only care about activities with text content.
                    if (activity.type === 'keystroke' || activity.type === 'paste') {
                        const appName = activity.appName || 'Unknown';
                        
                        // If this is the first time we see this app, initialize it.
                        if (!appTextSummary[appName]) {
                            appTextSummary[appName] = {
                                name: appName,
                                keystrokes: 0,
                                pastes: 0,
                                characters: 0,
                            };
                        }

                        // Increment counters based on activity type.
                        if (activity.type === 'keystroke') {
                            appTextSummary[appName].keystrokes++;
                            appTextSummary[appName].characters++;
                        } else if (activity.type === 'paste' && activity.text) {
                            appTextSummary[appName].pastes++;
                            appTextSummary[appName].characters += activity.text.length;
                        }
                    }
                });
            });

            // Convert the summary object to an array and filter out apps with NO text activity.
            const filteredReportData = Object.values(appTextSummary).filter(app => app.keystrokes > 0 || app.pastes > 0);
            
            // Sort the final list by the number of characters, descending.
            filteredReportData.sort((a, b) => b.characters - a.characters);

            if (filteredReportData.length === 0) {
                new Notification({ title: 'No Text Activity', body: 'No sessions contain any recorded keystrokes or pastes.' }).show();
                return { success: false, message: 'No text activity found to report.' };
            }

            // Send the final, filtered data to dashboard.html to be displayed for printing.
            mainWindow.show();
            mainWindow.webContents.send('generate-filtered-app-report', filteredReportData);

            // Wait for the dashboard to confirm it's ready for printing.
            await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));

            // Send the final command to trigger the print dialog.
            mainWindow.webContents.send('trigger-pdf-generation');
            return { success: true };

        } catch (error) {
            // console.error('Error in print-text-app-summary handler:', error);
            return { success: false, message: 'Failed to generate the application summary report.' };
        }
    });




    function saveSessionCounter() {
        try {
            fs.writeFileSync(SESSION_COUNTER_FILE, JSON.stringify({ counter: sessionCounter }, null, 2));
        } catch (error) {
            // console.error('Error saving session counter:', error);
        }
    }


    function createMainWindow() {
    mainWindow = new BrowserWindow({ 
        width: 1600, 
        height: 1000, 
        webPreferences: { 
            nodeIntegration: true, 
            contextIsolation: false 
        } 
    });
    mainWindow.loadFile('dashboard.html');
    mainWindow.on('closed', () => { mainWindow = null; });
    }




    function createControlWindow() {
        const { width } = screen.getPrimaryDisplay().workAreaSize;
        
        controlWindow = new BrowserWindow({
            width: 460,  /* CHANGE: Increase width for better spacing */
            height: 1050, /* You may need to adjust height as well */
            x: width - 460, /* Adjust x position accordingly */
            y: 20,
            frame: false,
            alwaysOnTop: true,
            skipTaskbar: true,
            resizable: true,
            transparent: true, 
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });
        controlWindow.setIgnoreMouseEvents(true, { forward: true });

        controlWindow.loadFile('controls.html');
        
        // controlWindow.webContents.openDevTools({ mode: 'detach' });
        controlWindow.setIgnoreMouseEvents(false); 
        controlWindow.setVisibleOnAllWorkspaces(true);

        controlWindow.on('close', (event) => {
            // Instead of quitting, we prevent the default closing action
            // and just hide the window. The app is still running in the background.
            event.preventDefault();
            controlWindow.hide();
        });
        
    }
    

    ipcMain.on('set-interactive', () => {
        controlWindow.setIgnoreMouseEvents(false);
    });

    ipcMain.on('resize-control-window', (event, newHeight) => {
        if (controlWindow && !controlWindow.isDestroyed()) {
            const [currentWidth, _] = controlWindow.getSize();
            // The 'true' at the end animates the resize smoothly
            controlWindow.setSize(currentWidth, newHeight, true);
        }
    });


    ipcMain.on('close-app', () => {
        if (controlWindow) {
        // This will trigger the 'close' event on the window,
        // which we've configured to hide the window instead of quitting.
        controlWindow.close();
        }
    });
    
    
    ipcMain.on('set-ignore', () => {
        controlWindow.setIgnoreMouseEvents(true, { forward: true });
    });

    async function startTracking() {
        if (isTracking) return;
        loadFilterLists(); 
        resetEntityMapping();

        isTracking = true;
        currentSessionActivities = []; 

        // Generate session ID with sequential number
        const timestamp = Date.now();
        sessionID = `session_${sessionCounter}_${timestamp}`;
        
        // // // // // // // console.log(`🎯 Starting Session #${sessionCounter} at ${new Date().toLocaleString()}`);
        // // // // // // // console.log(`📋 Session ID: ${sessionID}`);
        
        startTime = new Date();
        sessionData = {
            sessionID: sessionID,
            sessionNumber: sessionCounter,
            startTime: startTime,
            endTime: null,
            activities: [],
            apps: {}
        };

        keyListener = new GlobalKeyboardListener();

        keyListener.addListener(async (e, down) => {
            if (!isTracking || e.state !== 'DOWN') return;
            
            const context = await getCurrentContext();
            
            if (e.name === 'V' && (down['LEFT CTRL'] || down['RIGHT CTRL'])) {
                //console.log("copying code ")

                const originalText = clipboard.readText();
                if (originalText) {
                    // 1. Process the clipboard text to create the anonymized version.
                    const anonymizedText = anonymizeText(originalText);
                    const anonymizationResult = await anonymizeText(originalText);

                    // 2. IMPORTANT: Write the new, anonymized text back to the clipboard.
                    //    This ensures the paste operation uses the modified content.
                    // clipboard.writeText(anonymizedText);
                    clipboard.writeText(anonymizationResult.processedText);

                    // 3. Capture the activity for your application's logs.
                    // captureActivity('paste', {
                    //     text: anonymizedText, // Log the modified text
                    //     timestamp: new Date(),
                    //     sessionID: sessionID,
                    //     sessionNumber: sessionCounter,
                    //     ...context
                    // });

                    captureActivity('paste', {
                        text: anonymizationResult.processedText, // Use the correct property here too
                        timestamp: new Date(),
                        sessionID: sessionID,
                        sessionNumber: sessionCounter,
                        ...context
                    });
        
                }
                return; // Stop further processing for this key event
            }
            // ==================== END OF REPLACEMENT ====================
            
            // Record other keystrokes with session info
            if (e.name) {
                captureActivity('keystroke', {
                    key: e.name,
                    sessionID: sessionID,
                    sessionNumber: sessionCounter,
                    ...context
                });    
            }
        });


        // Start mouse tracking for this session
        startMouseTracking();
        
        // // // // // // // console.log(`✅ Session #${sessionCounter} tracking started successfully`);
    }

    function stopTracking() {
        if (!isTracking) return;
        
        isTracking = false;
        
        sessionData.endTime = new Date();
        const duration = sessionData.endTime - sessionData.startTime;
        
        // // // // // // // console.log(`🛑 Stopping Session #${sessionCounter}`);
        // // // // // // // console.log(`📊 Total Activities: ${currentSessionActivities.length}`);
        
        if (keyListener) {
            keyListener.kill();
            keyListener = null;
        }

        // Process and save session data
        if (currentSessionActivities.length > 0) {
            // Group activities by BOTH app name AND window title (not just app name)
            const sessionApps = {};
            
            currentSessionActivities.forEach(activity => {
                const appName = activity.appName || 'Unknown';
                const windowTitle = activity.windowTitle || 'Unknown';
                
                // Create unique key combining app name and window title
                const uniqueKey = `${appName}|||${windowTitle}`;
                
                if (!sessionApps[uniqueKey]) {
                    sessionApps[uniqueKey] = {
                        appName: appName,
                        windowTitle: windowTitle,
                        displayName: `${appName} - ${windowTitle}`, // For display purposes
                        activities: [],
                        firstSeen: activity.timestamp,
                        lastSeen: activity.timestamp,
                        totalActivities: 0,
                        keystrokes: 0,
                        pastes: 0,
                        mouseEvents: 0,
                        totalCharacters: 0
                    };
                }
                
                sessionApps[uniqueKey].activities.push(activity);
                sessionApps[uniqueKey].lastSeen = activity.timestamp;
                sessionApps[uniqueKey].totalActivities++;
                
                // Count different activity types
                if (activity.type === 'keystroke') {
                    sessionApps[uniqueKey].keystrokes++;
                    if (activity.key && activity.key.length === 1) {
                        sessionApps[uniqueKey].totalCharacters++;
                    }
                } else if (activity.type === 'paste') {
                    sessionApps[uniqueKey].pastes++;
                    sessionApps[uniqueKey].totalCharacters += (activity.text?.length || 0);
                } else if (activity.type === 'mouse') {
                    sessionApps[uniqueKey].mouseEvents++;
                }
            });

            // // // // // // console.log(`📱 Unique App/Window combinations in Session #${sessionCounter}:`);
            Object.keys(sessionApps).forEach(key => {
                const app = sessionApps[key];
                // // // // // // console.log(`   -> ${app.displayName} (${app.totalActivities} activities, ${app.totalCharacters} chars)`);
            });

            const completeSessionData = {
                sessionID: sessionID,
                sessionNumber: sessionCounter,
                startTime: sessionData.startTime.toISOString(),
                endTime: sessionData.endTime.toISOString(),
                duration: duration,
                totalActivities: currentSessionActivities.length,
                activities: currentSessionActivities,
                apps: sessionApps, // This now contains separate entries for each app+window combination
                mainContext: {
                    appName: Object.values(sessionApps).sort((a,b) => b.totalActivities - a.totalActivities)[0]?.appName || 'Unknown',
                    windowTitle: Object.values(sessionApps).sort((a,b) => b.totalActivities - a.totalActivities)[0]?.windowTitle || 'Unknown',
                    url: currentSessionActivities[0]?.url || 'N/A'
                }
            };
            
            saveSessionCounter();
            const filename = `session_${sessionCounter}_${Date.now()}.json`;
            fs.writeFile(path.join(SESSIONS_DIR, filename), JSON.stringify(completeSessionData, null, 2), (err) => { 

            });
            // // // // // // console.log(`💾 Session #${sessionCounter} saved as: ${filename}`);

            sessionCounter++;
            saveSessionCounter();

            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('new-session-saved');
                mainWindow.show();
            }
        }

        // Clear current session data
        currentSessionActivities = [];
        sessionID = null;
        
        // // // // // // console.log(`✅ Session #${sessionCounter - 1} completed and saved successfully`);
        // // // // // // console.log(`🔄 Ready for Session #${sessionCounter}`);
    }




    async function getCurrentContext() {
    try {
        const activeWindow = await activeWin();
        // // // // // console.log('activeWindow :>> ', activeWindow);
        return { windowTitle: activeWindow?.title || '?', appName: activeWindow?.owner?.name || '?', url: activeWindow?.url || 'N/A' };

        } 
        
        catch (error) { 

        return { windowTitle: '?', appName: '?', url: 'N/A' }; }

    }

    ipcMain.handle('print-specific-app', async (event, { appName, windowTitle, sessionId }) => {
        try {
            const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, sessionId)));
            
            // Filter for exact app + window title match
            const filteredActivities = sessionData.activities.filter(act => 
                act.appName === appName && act.windowTitle === windowTitle
            );
            
            // // // // // console.log(`Printing specific: App="${appName}", Window="${windowTitle}"`);
            // // // // // console.log(`Found ${filteredActivities.length} activities for this combination`);
            
            // Check if there's printable content
            const hasContent = filteredActivities.some(act => 
                act.type === 'keystroke' || act.type === 'paste'
            );
            
            if (!hasContent) {
                return { success: false, message: 'No text content found for this app/window combination' };
            }
            
            // Create isolated report data for this specific app+window
            const isolatedReportData = {
                sessionID: `${sessionData.sessionID}_${appName.replace(/\s+/g, '_')}_${windowTitle.replace(/\s+/g, '_')}`,
                sessionNumber: sessionData.sessionNumber,
                startTime: sessionData.startTime,
                endTime: sessionData.endTime,
                duration: sessionData.duration,
                activities: filteredActivities,
                totalActivities: filteredActivities.length,
                reportType: 'isolated', // Flag to indicate this is an isolated report
                targetApp: appName,
                targetWindow: windowTitle,
                apps: {
                    [`${appName}|||${windowTitle}`]: {
                        appName: appName,
                        windowTitle: windowTitle,
                        displayName: `${appName} - ${windowTitle}`,
                        activities: filteredActivities,
                        totalActivities: filteredActivities.length,
                        firstSeen: filteredActivities[0]?.timestamp,
                        lastSeen: filteredActivities[filteredActivities.length - 1]?.timestamp
                    }
                }
            };
            
            if (!mainWindow || mainWindow.isDestroyed()) {
                createMainWindow();
                await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
            }
            
            mainWindow.show();
            mainWindow.webContents.send('generate-report', isolatedReportData);
            
            await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));
            mainWindow.webContents.send('trigger-pdf-generation');

            return { success: true };
        } catch (error) {
            // console.error('Error in print-specific-app:', error);
            return { success: false, message: 'Failed to print app report.' };
        }
    });


    // ipcMain.handle('print-individual-app', async (event, { appName, appTitle, sessionId, sessionNumber }) => {
    //     try {
    //         const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, sessionId)));
            
    //         // Filter for specific app activities
    //         const appActivities = sessionData.activities.filter(act => 
    //             act.appName === appName && act.windowTitle === appTitle
    //         );
            
    //         // Only get text-based activities
    //         const textActivities = appActivities.filter(act => 
    //             act.type === 'keystroke' || act.type === 'paste'
    //         );
            
    //         // // // // // console.log(`App: ${appName}, Total: ${appActivities.length}, Text: ${textActivities.length}`);
            
    //         if (textActivities.length === 0) {
    //             return { success: false, message: `${appName} has no text content (only ${appActivities.length} mouse movements)` };
    //         }
            
    //         // Use ALL activities (including mouse) but ensure text exists
    //         const appOnlyData = {
    //             sessionID: sessionData.sessionID + '_' + appName.replace(/\s+/g, '_'),
    //             sessionNumber: sessionNumber,
    //             startTime: sessionData.startTime,
    //             endTime: sessionData.endTime,
    //             activities: appActivities, // Include all activities for this app
    //             totalActivities: appActivities.length,
    //             apps: {
    //                 [appName]: {
    //                     name: appName,
    //                     activities: appActivities,
    //                     totalActivities: appActivities.length,
    //                     firstSeen: appActivities[0]?.timestamp,
    //                     lastSeen: appActivities[appActivities.length - 1]?.timestamp
    //                 }
    //             }
    //         };
            
    //         if (!mainWindow || mainWindow.isDestroyed()) {
    //             createMainWindow();
    //             await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
    //         }
            
    //         mainWindow.show();
    //         mainWindow.webContents.send('generate-report', appOnlyData);
            
    //         await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));
    //         mainWindow.webContents.send('trigger-pdf-generation');

    //         return { success: true };
    //     } catch (error) {
    //         // console.error('Error printing individual app:', error);
    //         return { success: false, message: 'Failed to print app report.' };
    //     }
    // });


    ipcMain.handle('print-last-session', async () => {
        try {
            // 1. Get all session files from the sessions directory.
            const sessionFiles = fs.readdirSync(SESSIONS_DIR)
                                .filter(file => file.endsWith('.json'));

            // 2. Check if there are any sessions available to print.
            if (sessionFiles.length === 0) {
                // // // // // console.log('No sessions found to print.');
                // You can optionally show an error dialog to the user here.
                return { success: false, message: 'No saved sessions were found.' };
            }

            // 3. Sort the files to find the most recent one.
            // This sort function correctly parses the timestamp from filenames like 'session_1_1754137905613.json'.
            sessionFiles.sort((a, b) => {
                const timeA = parseInt(a.split('_').pop().replace('.json', ''), 10);
                const timeB = parseInt(b.split('_').pop().replace('.json', ''), 10);
                return timeB - timeA; // Sort in descending order to get the latest session first.
            });

            // 4. The most recent session is the first file in the sorted array.
            const lastSessionId = sessionFiles[0];
            // // // // // console.log(`Located last session to print: ${lastSessionId}`);

            // 5. Now, reuse your existing print logic from the 'print-session' handler.
            if (!mainWindow || mainWindow.isDestroyed()) {
                // // // // // console.log('Dashboard window not found, creating it for printing...');
                createMainWindow();
                // Wait for the new window to fully load its content.
                await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
                // // // // // console.log('Dashboard window is ready for printing.');
            }

            const sessionFilePath = path.join(SESSIONS_DIR, lastSessionId);
            const sessionDataToPrint = JSON.parse(fs.readFileSync(sessionFilePath));

            // Make sure the dashboard window is visible.
            mainWindow.show();
            
            // Send the specific session data to the dashboard to be rendered for printing.
            mainWindow.webContents.send('generate-report', sessionDataToPrint);
            
            // Wait for the dashboard to confirm that the report is rendered and ready.
            await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));

            // Tell the dashboard to trigger the final PDF generation/print dialog.
            mainWindow.webContents.send('trigger-pdf-generation');

            return { success: true };

        } catch (error) {
            // console.error('Error in print-last-session handler:', error);
            return { success: false, message: 'An error occurred while trying to print the last session.' };
        }
    });

    ipcMain.handle('print-app-list', async () => {
        try {
            // Step 1: Make sure the dashboard window exists to display the report.
            if (!mainWindow || mainWindow.isDestroyed()) {
                createMainWindow();
                await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
            }

            // Step 2: Read all session files from the disk.
            const allSessionFiles = fs.readdirSync(SESSIONS_DIR).filter(file => file.endsWith('.json'));
            if (allSessionFiles.length === 0) {
                new Notification({ title: 'No Data', body: 'There are no saved sessions to generate an app report.' }).show();
                return { success: false, message: 'No sessions found.' };
            }

            // Step 3: Process the files to summarize app usage.
            const appSummary = {};
            allSessionFiles.forEach(file => {
                const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, file)));
                if (sessionData && sessionData.apps) {
                    for (const appName in sessionData.apps) {
                        const app = sessionData.apps[appName];
                        if (!appSummary[appName]) {
                            appSummary[appName] = { name: appName, totalActivities: 0, totalTimeSpent: 0, sessionCount: 0 };
                        }
                        appSummary[appName].totalActivities += app.totalActivities || 0;
                        appSummary[appName].sessionCount++;
                        if (app.activities && app.activities.length > 1) {
                            const appStartTime = new Date(app.activities[0].timestamp);
                            const appEndTime = new Date(app.activities[app.activities.length - 1].timestamp);
                            appSummary[appName].totalTimeSpent += (appEndTime - appStartTime);
                        }
                    }
                }
            });

            const sortedAppSummary = Object.values(appSummary).sort((a, b) => b.totalActivities - a.totalActivities);

            // Step 4: Send the final, calculated data to dashboard.html to be displayed.
            mainWindow.show();
            mainWindow.webContents.send('generate-app-summary-report', sortedAppSummary);

            // Step 5: Wait for the dashboard to confirm it's ready for printing.
            await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));

            // Step 6: Send the final command to trigger the print dialog on the dashboard window.
            mainWindow.webContents.send('trigger-pdf-generation');
            return { success: true };

        } catch (error) {
            // console.error('Error in print-app-list handler:', error);
            return { success: false, message: 'Failed to generate the application summary report.' };
        }
    });

    ipcMain.handle('print-choose-session', async () => {
        try {
            if (!mainWindow || mainWindow.isDestroyed()) {
                createMainWindow();
            }
            mainWindow.show();
            mainWindow.focus(); // Bring the window to the front
            return { success: true, message: 'Dashboard shown for session selection.' };
        } catch (error) {
            // console.error('Error showing dashboard for session selection:', error);
            return { success: false, message: 'Could not show dashboard.' };
        }
    });

    function captureActivity(type, data) {
        if (!isTracking || !sessionID) return;

        const appName = (data.appName || 'unknown').toLowerCase();
        const windowTitle = (data.windowTitle || 'unknown').toLowerCase();

        // // // // // console.log(`\n--- [ACTIVITY FILTER CHECK] ---`);
        // // // // // console.log(`App: "${appName}", Window: "${windowTitle}"`);
        // // // // // console.log(`Filter Apps: ${filterApps}, Filter Window Titles: ${filterWindowTitle}`);

        // Determine what text to search in based on flags
        let searchContext = '';
        if (filterApps && filterWindowTitle) {
            searchContext = `${appName} ${windowTitle}`;
            // // // // // console.log(`Checking both app and window title: "${searchContext}"`);
        } else if (filterApps) {
            searchContext = appName;
            // // // // // console.log(`Checking app name only: "${searchContext}"`);
        } else if (filterWindowTitle) {
            searchContext = windowTitle;
            // // // // // console.log(`Checking window title only: "${searchContext}"`);
        } else {
            // If no filtering flags are set, track everything
            // // // // // console.log(`No filtering enabled - tracking all activities`);
        }

        // Only apply filtering if at least one flag is enabled
        if (filterApps || filterWindowTitle) {
            // Priority 1: Include List (whitelist mode)
            if (includeList.length > 0) {
                const isIncluded = includeList.some(keyword => {
                    const match = searchContext.includes(keyword);
                    if (match) // // // // // console.log(`✓ Found include keyword: "${keyword}"`);
                    return match;
                });
                
                if (!isIncluded) {
                    // // // // // console.log(`❌ FILTERED OUT: Not in include list`);
                    // // // // // console.log(`-----------------------------`);
                    return; // Don't track this activity
                }
                // // // // // console.log(`✅ INCLUDED: Found in include list`);
            }
            // Priority 2: Exclude List (blacklist mode) - only if include list is empty
            else if (excludeList.length > 0) {
                const isExcluded = excludeList.some(keyword => {
                    const match = searchContext.includes(keyword);
                    if (match) // // // // // console.log(`✗ Found exclude keyword: "${keyword}"`);
                    return match;
                });
                
                if (isExcluded) {
                    // // // // // console.log(`❌ FILTERED OUT: Found in exclude list`);
                    // // // // // console.log(`-----------------------------`);
                    return; // Don't track this activity
                }
                // // // // // console.log(`✅ ALLOWED: Not in exclude list`);
            }
        }

        // // // // // console.log(`✅ TRACKING: Activity will be recorded`);
        // // // // // console.log(`-----------------------------`);

        // Create activity object
        const activity = {
            id: Date.now() + Math.random(),
            type,
            timestamp: new Date().toISOString(),
            sessionID: sessionID,
            sessionNumber: sessionCounter,
            ...data
        };

        if (type === 'keystroke') {
            // // // // // console.log(`⌨️ Session #${sessionCounter} | ${activity.appName} | Key: ${activity.key}`);
        } else if (type === 'paste') {
            // // // // // console.log(`📋 Session #${sessionCounter} | ${activity.appName} | Paste: ${activity.text?.substring(0, 50)}...`);
        }

        // Store the activity
        trackingData.push(activity);
        if (sessionData) {
            sessionData.activities.push(activity);
        }
        currentSessionActivities.push(activity);
        
        // Update dashboard if open
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('activity-update', activity);
        }
    }

    // IPC handlers for filter management
    ipcMain.handle('get-filter-config', () => {
        return {
            filterApps,
            filterWindowTitle,
            includeList,
            excludeList
        };
    });


    ipcMain.handle('update-filter-config', (event, config) => {
        try {
            filterApps = config.filterApps;
            filterWindowTitle = config.filterWindowTitle;
            
            // Save to root directory instead of userData
            const configFilePath = path.join(__dirname, 'filter_config.json');
            fs.writeFileSync(configFilePath, JSON.stringify({
                filterApps,
                filterWindowTitle
            }, null, 2));
            
            // // // // // console.log('Filter configuration updated:', { filterApps, filterWindowTitle });
            return { success: true };
        } catch (error) {
            // console.error('Error updating filter config:', error);
            return { success: false };
        }
    });

    ipcMain.handle('reload-filters', () => {
        loadFilterLists();
        return { success: true };
    });

    function startMouseTracking() {
        const trackMouse = async () => {
            if (!isTracking || !sessionID) return;
            
            const mousePos = screen.getCursorScreenPoint();
            const context = await getCurrentContext();
            // // // // // console.log('context :>> ', context);
            captureActivity('mouse', {
                x: mousePos.x,
                y: mousePos.y,
                timestamp: new Date(),
                sessionID: sessionID,
                sessionNumber: sessionCounter,
                ...context
            });
            
            setTimeout(trackMouse, 100);
        };
        
        trackMouse();
    }

    ipcMain.handle('get-all-sessions', () => {
        const sessionFiles = fs.readdirSync(SESSIONS_DIR).filter(file => file.endsWith('.json'));
        
        return sessionFiles.map(file => {
            try {
                const data = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, file)));
                
                // Convert the apps object to an array with separate entries
                const appsArray = Object.values(data.apps || {}).map(app => ({
                    appName: app.appName,
                    windowTitle: app.windowTitle,
                    displayName: app.displayName || `${app.appName} - ${app.windowTitle}`,
                    totalActivities: app.totalActivities,
                    keystrokes: app.keystrokes || 0,
                    pastes: app.pastes || 0,
                    totalCharacters: app.totalCharacters || 0,
                    firstSeen: app.firstSeen,
                    lastSeen: app.lastSeen
                }));
                
                return {
                    id: file,
                    sessionNumber: data.sessionNumber || 'Unknown',
                    sessionID: data.sessionID,
                    startTime: data.startTime,
                    endTime: data.endTime,
                    duration: data.duration,
                    totalActivities: data.totalActivities,
                    apps: appsArray, // Now an array of separate app+window combinations
                    mainContext: data.mainContext
                };
            } catch { 
                return null; 
            }
        }).filter(s => s).sort((a, b) => (b.sessionNumber || 0) - (a.sessionNumber || 0));
    });

    ipcMain.handle('delete-all-sessions', () => {
        try {
            fs.readdirSync(SESSIONS_DIR).forEach(file => fs.unlinkSync(path.join(SESSIONS_DIR, file)));

            sessionCounter = 1;
            saveSessionCounter();

        // Tell dashboard to refresh its (now empty) list
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('new-session-saved'); 
        }
        return { success: true };
        } catch (error) { 
            // console.error('Failed to delete sessions:', error);
            return { success: false }; }
    });

    

    ipcMain.handle('search-all-data', async (event, searchTerm) => {
        if (!searchTerm || searchTerm.trim() === '') {
            return [];
        }

        const matchingSessionIds = new Set();
        const lowerCaseSearchTerm = searchTerm.toLowerCase();

        try {
            const sessionFiles = fs.readdirSync(SESSIONS_DIR).filter(file => file.endsWith('.json'));

            for (const file of sessionFiles) {
                const filePath = path.join(SESSIONS_DIR, file);
                const sessionData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

                if (!sessionData || !Array.isArray(sessionData.activities)) {
                    continue;
                }

                let fullTextContent = '';
                let metadataMatch = false;

                // This loop checks metadata and builds a single string of all typed/pasted content
                for (const activity of sessionData.activities) {
                    // Check for match in app name or window title
                    if ((activity.appName && activity.appName.toLowerCase().includes(lowerCaseSearchTerm)) ||
                        (activity.windowTitle && activity.windowTitle.toLowerCase().includes(lowerCaseSearchTerm))) {
                        metadataMatch = true;
                    }

                    // Build the full text string
                    if (activity.type === 'paste' && activity.text) {
                        fullTextContent += activity.text + ' ';
                    } else if (activity.type === 'keystroke' && activity.key) {
                        if (activity.key.length === 1) {
                            fullTextContent += activity.key;
                        } else if (activity.key === 'SPACE') {
                            fullTextContent += ' ';
                        }
                    }
                }
                const contentMatch = fullTextContent.toLowerCase().includes(lowerCaseSearchTerm);
                if (metadataMatch || contentMatch) {
                    matchingSessionIds.add(file);
                }
            }
        } catch (error)
        {
            // console.error('Error during file search:', error);
            return [];
        }

        return Array.from(matchingSessionIds);
    });

    ipcMain.handle('get-session-app-breakdown', (event, sessionId) => {
        try {
            const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, sessionId)));
            
            // Group activities by app + window title combination
            const appWindowBreakdown = {};
            
            sessionData.activities.forEach(activity => {
                const appName = activity.appName || 'Unknown';
                const windowTitle = activity.windowTitle || 'Unknown';
                const combinedKey = `${appName}|||${windowTitle}`; // Use special separator
                
                if (!appWindowBreakdown[combinedKey]) {
                    appWindowBreakdown[combinedKey] = {
                        appName: appName,
                        windowTitle: windowTitle,
                        activities: [],
                        keystrokes: 0,
                        pastes: 0,
                        mouseClicks: 0,
                        totalCharacters: 0,
                        firstSeen: activity.timestamp,
                        lastSeen: activity.timestamp
                    };
                }
                
                appWindowBreakdown[combinedKey].activities.push(activity);
                appWindowBreakdown[combinedKey].lastSeen = activity.timestamp;
                
                // Count different activity types
                if (activity.type === 'keystroke') {
                    appWindowBreakdown[combinedKey].keystrokes++;
                    if (activity.key && activity.key.length === 1) {
                        appWindowBreakdown[combinedKey].totalCharacters++;
                    }
                } else if (activity.type === 'paste') {
                    appWindowBreakdown[combinedKey].pastes++;
                    appWindowBreakdown[combinedKey].totalCharacters += (activity.text?.length || 0);
                } else if (activity.type === 'mouse') {
                    appWindowBreakdown[combinedKey].mouseClicks++;
                }
            });
            
            // Convert to array and sort by total characters (most productive first)
            const breakdown = Object.values(appWindowBreakdown)
                .filter(item => item.keystrokes > 0 || item.pastes > 0) // Only include items with text activity
                .sort((a, b) => b.totalCharacters - a.totalCharacters);
                
            // // // // // console.log(`Session breakdown: ${breakdown.length} unique app/window combinations with text activity`);
            
            return breakdown;
        } catch (error) {
            // console.error('Error getting session app breakdown:', error);
            return [];
        }
    });
    ipcMain.handle('get-session-details', (event, sessionId) => {
        try {
            // // // // // console.log('Looking for session file:', sessionId);
            const filePath = path.join(SESSIONS_DIR, sessionId);
            
            if (!fs.existsSync(filePath)) {
                // // // // // console.log('File does not exist:', filePath);
                return null;
            }
            
            const data = fs.readFileSync(filePath, 'utf8');
            return JSON.parse(data);
        } catch (error) {
            // console.error('Error reading session file:', error);
            return null;
        }
    });

    function saveSessionData() {
        const filename = `session_${Date.now()}.json`;
        const filepath = path.join(DATA_DIR, filename);
        
        fs.writeFileSync(filepath, JSON.stringify(sessionData, null, 2));
    }


    function formatDuration(milliseconds) {
        if (!milliseconds || milliseconds < 0) return '0s';
        
        const seconds = Math.floor(milliseconds / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);
        
        if (hours > 0) {
            return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
        } else if (minutes > 0) {
            return `${minutes}m ${seconds % 60}s`;
        } else {
            return `${seconds}s`;
        }
    }

    function generateReport() {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('generate-report', sessionData);
            if (!isInvisible) {
                mainWindow.show();
            }
        }
    }

    // ipcMain.handle('start-tracking', async () => { // <-- Added 'async' here
    //     await startTracking();                     // <-- Added 'await' here
    //     return { success: true };
    // });
    ipcMain.handle('start-tracking', async () => {
        keyListener = new GlobalKeyboardListener();

        await startTrackingEnhanced();
        return { success: true };
    });


    function anonymizeText(originalText) {
        return anonymizeTextEnhanced(originalText);
    }




    ipcMain.handle('stop-tracking', () => {
        keyListener.removeListener();
        keyListener = null; // or this is implied by removeListener

        stopTracking();
        return { success: true };
    });

    ipcMain.handle('toggle-invisible', (event, invisible) => {
        isInvisible = invisible;
        if (controlWindow) {
            if (invisible) {
                controlWindow.hide();
                new Notification({
                    title: 'Tracker is Now Invisible',
                    body: 'Press Ctrl+Shift+Alt+D to show the controls again.'
                }).show();
                // Auto-start tracking if not already running
                if (!isTracking) {
                    startTracking();
                }
            } else {
                controlWindow.show();
            }
        }
        return { success: true };
    });

    ipcMain.handle('get-tracking-data', () => {
        return trackingData;
    });


    ipcMain.handle('get-text-for-app-window', (event, { sessionId, appName, windowTitle }) => {
        try {
            const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, sessionId)));
            
            // Filter activities for exact app + window match
            const relevantActivities = sessionData.activities.filter(act => 
                act.appName === appName && 
                act.windowTitle === windowTitle &&
                (act.type === 'keystroke' || act.type === 'paste')
            ).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
            
            // Reconstruct text content
            let reconstructedText = '';
            let textSegments = [];
            
            relevantActivities.forEach(activity => {
                if (activity.type === 'paste' && activity.text) {
                    reconstructedText += activity.text;
                    textSegments.push({
                        type: 'paste',
                        content: activity.text,
                        timestamp: activity.timestamp,
                        length: activity.text.length
                    });
                } else if (activity.type === 'keystroke' && activity.key) {
                    if (activity.key.length === 1) {
                        reconstructedText += activity.key;
                    } else if (activity.key === 'SPACE') {
                        reconstructedText += ' ';
                    } else if (activity.key === 'ENTER') {
                        reconstructedText += '\n';
                    } else if (activity.key === 'TAB') {
                        reconstructedText += '\t';
                    } else if (activity.key === 'BACKSPACE' && reconstructedText.length > 0) {
                        reconstructedText = reconstructedText.slice(0, -1);
                    }
                    
                    textSegments.push({
                        type: 'keystroke',
                        content: activity.key,
                        timestamp: activity.timestamp
                    });
                }
            });
            
            return {
                appName,
                windowTitle,
                reconstructedText,
                textSegments,
                totalTextActivities: relevantActivities.length,
                totalCharacters: reconstructedText.length,
                wordCount: reconstructedText.split(/\s+/).filter(word => word.length > 0).length
            };
            
        } catch (error) {
            // console.error('Error getting text for app+window:', error);
            return null;
        }
    });

    ipcMain.handle('get-text-content', (event, { sessionId, appName, windowTitle }) => {
        try {
            const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, sessionId)));
            
            // Filter for specific app + window combination
            const relevantActivities = sessionData.activities.filter(act => 
                act.appName === appName && act.windowTitle === windowTitle &&
                (act.type === 'keystroke' || act.type === 'paste')
            ).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
            
            // Reconstruct the text content
            let reconstructedText = '';
            let textSegments = [];
            
            relevantActivities.forEach(activity => {
                if (activity.type === 'paste' && activity.text) {
                    reconstructedText += activity.text;
                    textSegments.push({
                        type: 'paste',
                        content: activity.text,
                        timestamp: activity.timestamp
                    });
                } else if (activity.type === 'keystroke' && activity.key) {
                    if (activity.key.length === 1) {
                        reconstructedText += activity.key;
                        textSegments.push({
                            type: 'keystroke',
                            content: activity.key,
                            timestamp: activity.timestamp
                        });
                    } else if (activity.key === 'SPACE') {
                        reconstructedText += ' ';
                        textSegments.push({
                            type: 'keystroke',
                            content: ' ',
                            timestamp: activity.timestamp
                        });
                    } else if (activity.key === 'ENTER') {
                        reconstructedText += '\n';
                        textSegments.push({
                            type: 'keystroke',
                            content: '\n',
                            timestamp: activity.timestamp
                        });
                    }
                    // Handle backspace by removing last character
                    else if (activity.key === 'BACKSPACE' && reconstructedText.length > 0) {
                        reconstructedText = reconstructedText.slice(0, -1);
                        textSegments.push({
                            type: 'keystroke',
                            content: '[BACKSPACE]',
                            timestamp: activity.timestamp
                        });
                    }
                }
            });
            
            return {
                appName,
                windowTitle,
                reconstructedText,
                textSegments,
                totalActivities: relevantActivities.length,
                totalCharacters: reconstructedText.length
            };
            
        } catch (error) {
            // console.error('Error getting text content:', error);
            return null;
        }
    });


    ipcMain.handle('show-dashboard', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
    } else {
        createMainWindow();
        mainWindow.show();
    }
    return { success: true };
    });



    // Add this IPC handler to main.js
    ipcMain.handle('force-app-refresh', async () => {
        // // // // // console.log('🔄 Force refresh requested...');
        
        try {
            // Clear all caches
            const windows = BrowserWindow.getAllWindows();
            for (const window of windows) {
                if (!window.isDestroyed()) {
                    await window.webContents.session.clearCache();
                    await window.webContents.session.clearStorageData();
                }
            }
            
            // Recreate control window with fresh theme
            if (controlWindow && !controlWindow.isDestroyed()) {
                controlWindow.close();
            }
            
            setTimeout(() => {
                createControlWindow();
            }, 500);
            
            return { success: true, version: app.getVersion() };
        } catch (error) {
            // console.error('Error during force refresh:', error);
            return { success: false };
        }
    });

    // Add global shortcut for force refresh


    app.whenReady().then(() => {
        anonymizerWorker = new Worker(path.join(__dirname, 'anonymizer-worker.js'), {
            workerData: {
                companiesSmallFilePath: path.join(__dirname, 'companiessmall.txt'),
                namesFileLinesPath: path.join(__dirname, 'names.txt'),
                allTxtPath: path.join(__dirname, 'all.txt')
            }
        });
    

        

        ipcMain.handle('select-input-file', async () => {
            const result = await dialog.showOpenDialog({
                properties: ['openFile'],
                filters: [
                    { name: 'Documents', extensions: ['csv', 'xlsx', 'xml', 'json', 'txt'] },
                    { name: 'All Files', extensions: ['*'] }
                ]
            });
            if (!result.canceled) {
                return result.filePaths[0];
            }
            return null;
        });


        ipcMain.handle('select-output-folder', async () => {
            const result = await dialog.showOpenDialog({
                properties: ['openDirectory']
            });
            if (!result.canceled) {
                return result.filePaths[0];
            }
            return null;
        });


        ipcMain.handle('process-file', async (event, {
            inputPath,
            outputPath
        }) => {
            const ext = path.extname(inputPath).toLowerCase();
            const outputFilePath = path.join(outputPath, `${path.basename(inputPath, ext)}_anonymized${ext}`);
        
            // This function now uses a unique ID for every single request,
            // making batch processing stable and eliminating the "no active context" error.
            const getAnonymizedText = (text) => {
                return new Promise((resolve) => {
                    const textToProcess = String(text || '');
                    if (!textToProcess.trim()) {
                        return resolve(textToProcess);
                    }
                    const responseEvent = `anonymizer-result-${Date.now()}-${Math.random()}`;
        
                    const listener = (result) => {
                        if (result.responseEvent === responseEvent && result.status === 'final') {
                            anonymizerWorker.removeListener('message', listener);
                            resolve(result.processedText);
                        }
                    };
                    anonymizerWorker.on('message', listener);
                    anonymizerWorker.postMessage({
                        text: textToProcess,
                        datasetSettings,
                        responseEvent
                    });
                });
            };
        
            try {
                const fileStats = fs.statSync(inputPath);
                const totalSize = fileStats.size;
                let processedBytes = 0;
                const BATCH_SIZE = 200;
        
                // REMOVED THE SIZE_LIMITS CHECK - The streaming implementation below handles large files.
        
                const updateProgress = (bytes) => {
                    processedBytes += bytes;
                    const progress = totalSize > 0 ? Math.min(100, Math.round((processedBytes / totalSize) * 100)) : 0;
                    if (controlWindow && !controlWindow.isDestroyed()) {
                        controlWindow.webContents.send('processing-update', {
                            progress,
                            status: `Processing... ${progress}%`
                        });
                    }
                };
        
                controlWindow.webContents.send('processing-update', {
                    progress: 0,
                    status: 'Starting processing...'
                });
        
                if (ext === '.txt') {
                  const readStream = fs.createReadStream(inputPath, {
    encoding: 'utf8',
    autoClose: true
});

                    const writeStream = fs.createWriteStream(outputFilePath);
                    const rl = readline.createInterface({
                        input: readStream,
                        crlfDelay: Infinity
                    });
                    for await (const line of rl) {
                        const processedLine = await getAnonymizedText(line);
                        writeStream.write(processedLine + '\n');
                        updateProgress(Buffer.byteLength(line, 'utf8'));
                    }
                    writeStream.end();
        
                } else if (ext === '.csv') {
                    const readStream = fs.createReadStream(inputPath);
                    const writeStream = fs.createWriteStream(outputFilePath);
        
                    const anonymizerTransform = new Transform({
                        objectMode: true,
                        async transform(row, encoding, callback) {
                            try {
                                const processedRow = {};
                                for (const key in row) {
                                    processedRow[key] = await getAnonymizedText(String(row[key] || ''));
                                }
                                updateProgress(Buffer.byteLength(JSON.stringify(row), 'utf8'));
                                this.push(processedRow);
                                callback();
                            } catch (err) {
                                callback(err);
                            }
                        }
                    });
        
                    const records = await new Promise((resolve, reject) => {
                        const results = [];
                        readStream.pipe(csv()).on('data', (data) => results.push(data)).on('end', () => resolve(results)).on('error', reject);
                    });
                    
                    const headers = records.length > 0 ? Object.keys(records[0]).map(h => ({id: h, title: h})) : [];
                    const csvWriter = createObjectCsvWriter({
                        path: outputFilePath,
                        header: headers
                    });
                    
                    // This now correctly streams for processing after getting headers.
                    let dataToWrite = [];
                    const processingStream = fs.createReadStream(inputPath).pipe(csv());
                    for await (const row of processingStream) {
                        for (const key in row) {
                            row[key] = await getAnonymizedText(String(row[key] || ''));
                        }
                        dataToWrite.push(row);
                        if (dataToWrite.length >= BATCH_SIZE) {
                            await csvWriter.writeRecords(dataToWrite);
                            dataToWrite = [];
                        }
                    }
                    if (dataToWrite.length > 0) {
                        await csvWriter.writeRecords(dataToWrite);
                    }
        
                }
                
                else if (ext === '.json') {
    controlWindow.webContents.send('processing-update', {
        progress: 5,
        status: 'Processing JSON file...'
    });

    const readStream = fs.createReadStream(inputPath, { encoding: 'utf8' });
    const writeStream = fs.createWriteStream(outputFilePath);
    const rl = readline.createInterface({
        input: readStream,
        crlfDelay: Infinity
    });

    let firstEntry = true;
    writeStream.write('['); // Start the JSON array in the output file.

    // Process the file line by line. This handles both newline-delimited and single-line concatenated JSON.
    for await (const line of rl) {
        if (!line.trim()) continue; // Skip empty lines

        // 1. Fix the line by inserting commas between adjacent JSON objects.
        const fixedLine = line.replace(/}\s*{/g, '},{');
        
        // 2. Wrap the fixed line in brackets to make it a temporary, valid JSON array string for parsing.
        const lineAsArrayString = `[${fixedLine}]`;

        try {
            const entriesOnLine = JSON.parse(lineAsArrayString);
            
            // 3. Process each object that was on the line.
            for (const entry of entriesOnLine) {
                if (!firstEntry) {
                    writeStream.write(',');
                }
                const anonymizedEntry = await anonymizeJsonEntry(entry);
                writeStream.write(JSON.stringify(anonymizedEntry));
                firstEntry = false;
            }
        } catch (error) {
            console.error(`Skipping invalid JSON segment on line. Error: ${error.message}`);
            // This allows the process to continue even if one line is corrupt.
        }
        updateProgress(Buffer.byteLength(line, 'utf8'));
    }

    writeStream.end(']'); // Close the JSON array in the output file.
    
    // Wait for the file to finish writing before sending the success message.
    await new Promise((resolve, reject) => {
        writeStream.on('finish', resolve);
        writeStream.on('error', reject);
    });

    async function anonymizeJsonEntry(item) {
        if (Array.isArray(item)) {
            return Promise.all(item.map(anonymizeJsonEntry));
        }
        if (typeof item === 'object' && item !== null) {
            const newObj = {};
            for (const key in item) {
                newObj[key] = await anonymizeJsonEntry(item[key]);
            }
            return newObj;
        }
        if (typeof item === 'string') {
            return getAnonymizedText(item);
        }
        return item;
    }
}
                

                else if (ext === '.xlsx') {
                     controlWindow.webContents.send('processing-update', {
                        progress: 5,
                        status: 'Reading XLSX file...'
                    });
        
                    const newWorkbook = new ExcelJS.stream.xlsx.WorkbookWriter({
                        filename: outputFilePath,
                        useStyles: true,
                        useSharedStrings: true
                    });
        
                    const workbook = new ExcelJS.Workbook();
                    await workbook.xlsx.readFile(inputPath);
        
                    for (const worksheet of workbook.worksheets) {
                        const newWorksheet = newWorkbook.addWorksheet(worksheet.name);
                        newWorksheet.columns = worksheet.columns;
        
                        let rowCount = 0;
                        for (const row of worksheet.getRows(1, worksheet.rowCount)) {
                            const newRow = [];
                            row.eachCell({ includeEmpty: true }, (cell) => {
                                newRow.push(cell.value);
                            });
                            
                            const processedRowValues = await Promise.all(
                                newRow.map(val => getAnonymizedText(String(val || '')))
                            );
                            
                            newWorksheet.addRow(processedRowValues).commit();
                            rowCount++;
                            updateProgress(Buffer.byteLength(JSON.stringify(newRow), 'utf8'));
                        }
                    }
                    await newWorkbook.commit();
                } else {
                    throw new Error(`Unsupported file type: ${ext}`);
                }
        
                controlWindow.webContents.send('processing-update', {
                    progress: 100,
                    status: `Success! File saved to ${outputFilePath}`
                });
                return {
                    success: true
                };
        
            } catch (error) {
                console.error("File processing error:", error);
                controlWindow.webContents.send('processing-update', {
                    progress: 0,
                    status: `Error: ${error.message}`
                });
                return {
                    success: false,
                    message: error.message
                };
            }
        });

        anonymizerWorker.on('message', (anonymizationResult) => {
            // Route messages with a responseEvent (from file processing)
            if (anonymizationResult.responseEvent) {
                anonymizerWorker.emit(anonymizationResult.responseEvent, anonymizationResult);
                return;
            }
    
            // Guard against messages arriving before clipboard context is ready.
            if (!latestClipboardContext) {
                console.error("Worker message received, but no active clipboard context.");
                return;
            }
    
            const { originalText } = latestClipboardContext;
            const finalProcessedText = typeof anonymizationResult.processedText === 'string' ? anonymizationResult.processedText : originalText;
    
            // Update clipboard and global state ONLY on final results
            if (anonymizationResult.status === 'final' || anonymizationResult.status === 'extraMode_complete' || anonymizationResult.status === 'deepScan_complete') {
                clipboard.writeText(finalProcessedText);
                global.lastCopiedText = finalProcessedText;
                isCurrentlyProcessing = false; // Release the lock
            }
    
            // Update the UI with the latest results
            if (controlWindow && !controlWindow.isDestroyed()) {
                controlWindow.webContents.send('new-replacements', {
                    replacements: anonymizationResult.replacements,
                    processedText: finalProcessedText,
                    unmatchedOrganizations: anonymizationResult.unmatchedOrganizations || [],
                    status: anonymizationResult.status
                });
            }
        });
    
        anonymizerWorker.on('error', error => console.error('Anonymizer worker error:', error));
        anonymizerWorker.on('exit', code => {
            if (code !== 0) console.error(`Anonymizer worker stopped with exit code ${code}`);
        });
    
    

        loadDatasetSettings(); // Load settings on startup
        global.lastCopiedText = clipboard.readText(); // Initialize to prevent firing on startup.

        
        loadFilterLists(); // <-- ADD THIS LINE
        loadCustomLexicon(); // <<< ADD THIS LINE HERE
        loadSessionCounter(); // Load the counter first
        originalClipboardContent = '';
        lastProcessedContent = '';
        pasteToggle = false;

        
        setInterval(async () => {
            // We check the lock first. If the worker is busy, we do nothing.
            // if (isTracking && !isCurrentlyProcessing) {
                if (isTracking) {

                let currentText = clipboard.readText();
        
                // The condition to start processing
                if (currentText && currentText !== 'Processing...' && global.lastCopiedText !== currentText) {
                    
                    // 1. Lock the process immediately
                    // isCurrentlyProcessing = true;
        
                    if (anonymizerWorker) { anonymizerWorker.terminate(); }
                    anonymizerWorker = new Worker(path.join(__dirname, 'anonymizer-worker.js'), {
                        workerData: {
                            // companiesFilePath: path.join(__dirname, 'companies.txt'),
                            companiesSmallFilePath: path.join(__dirname, 'companiessmall.txt'),
                            // companiesSmallPlusFilePath: path.join(__dirname, 'companiessmallplus.txt'),
                            namesFileLinesPath: path.join(__dirname, 'names.txt'),
                            allTxtPath: path.join(__dirname, 'all.txt')
                        }
                    });
                                    anonymizerWorker.on('message', (anonymizationResult) => {
                        // --- Paste your original '.on('message', ...)' handler code here ---
                        // It starts with: const { originalText } = latestClipboardContext;
                        // And ends with: isCurrentlyProcessing = false;
                        const { originalText } = latestClipboardContext;
                        const finalProcessedText = typeof anonymizationResult.processedText === 'string' ? anonymizationResult.processedText : originalText;
                    
                        if (anonymizationResult.status === 'final' || anonymizationResult.status === 'extraMode_complete') {
                            clipboard.writeText(finalProcessedText);
                            global.lastCopiedText = finalProcessedText;
                            isCurrentlyProcessing = false; // Release the lock
                        }
                        
                        if (controlWindow && !controlWindow.isDestroyed()) {
                            controlWindow.webContents.send('new-replacements', {
                                replacements: anonymizationResult.replacements,
                                processedText: finalProcessedText,
                                unmatchedOrganizations: anonymizationResult.unmatchedOrganizations || [],
                                status: anonymizationResult.status
                            });
                        }
                    });
                    
                    const context = await getCurrentContext();
                    if (!shouldProcessCurrentWindow(context)) {
                        isCurrentlyProcessing = false; // Release lock if we skip this window
                        return;
                    }
                    
                    // 2. Prepare the data for the worker
                    const originalText = currentText;
                    latestClipboardContext = { originalText: originalText };
        
                    // THE BUGGY LINE "global.lastCopiedText = currentText;" IS NOW GONE.
        
                    // 3. Set the placeholder and send the text to the worker
                    clipboard.writeText('Processing...');
                    anonymizerWorker.postMessage({
                        text: originalText,
                        datasetSettings: datasetSettings
                    });
                }
            }

            
        }, 100);
        



        if (isInvisible) {
            startTracking();
        } else {
            createControlWindow();
        }
    
    

        
        // autoUpdater.checkForUpdatesAndNotify();


        // autoUpdater.on('checking-for-update', () => {
        //     sendUpdateMessage('Checking for update...');
        //   });
        
        //   autoUpdater.on('update-available', (info) => {
        //     sendUpdateMessage(`Update available: version ${info.version}. Starting download...`);
        //     // Now we manually trigger the download
        //     autoUpdater.downloadUpdate();
        //   });

        //   autoUpdater.on('update-not-available', (info) => {
        //     sendUpdateMessage('No new update available.');
        //   });
                
        //   autoUpdater.on('error', (err) => {
        //     sendUpdateMessage('Error in auto-updater: ' + err.toString());
        //   });
        
        //   globalShortcut.register('CommandOrControl+Shift+Alt+F', async () => {
        //     // // // // // console.log('🔄 Force refresh shortcut pressed');
        //     await ipcRenderer.invoke('force-app-refresh');
        // });
        
        //   autoUpdater.on('download-progress', (progressObj) => {
        //     let message = `Downloading: ${Math.round(progressObj.percent)}%`;
        //     sendUpdateMessage(message);
        //   });
        

        

    
        

        //   autoUpdater.on('update-downloaded', (info) => {
        //     sendUpdateMessage(`Update ${info.version} downloaded. Ready to install.`);
        
        //     if (isInvisible) {
        //       // INVISIBLE MODE: Show a system notification
        //       const notification = new Notification({
        //         title: 'Update Ready to Install',
        //         body: `Version ${info.version} is downloaded. Click here to restart and install.`
        //       });
        //       notification.on('click', () => {
        //         log.info('Notification clicked. Quitting and installing update silently.');
        //         // MODIFICATION: Add 'true' to install silently and restart the app
        //         autoUpdater.quitAndInstall(true, true); 
        //       });
        //       notification.show();
        //     } else {
        //       // VISIBLE MODE: Show a dialog box
        //       dialog.showMessageBox({
        //         type: 'info',
        //         title: 'Update Ready',
        //         message: `A new version (${info.version}) has been downloaded. Restart the application to apply the update?`,
        //         buttons: ['Restart', 'Later']
        //       }).then((buttonIndex) => {
        //         if (buttonIndex.response === 0) {
        //           // MODIFICATION: Add 'true' to install silently and restart the app
        //           autoUpdater.quitAndInstall(true, true);
        //         }
        //       });
        //     }
        //   });
        

        // setInterval(() => {
        //     if (!app.isPackaged) return; // Don't check during development
        //     autoUpdater.checkForUpdatesAndNotify();
        // }, 300000); 


        app.on('before-quit', (event) => {
            // Kill all child processes
            if (anonymizerWorker) {
                anonymizerWorker.terminate();
            }
            
            if (keyListener) {
                keyListener.kill();
            }
            
            // Force kill any remaining processes
            if (process.platform === 'win32') {
                spawn('taskkill', ['/f', '/im', 'maskcopy.exe'], { stdio: 'ignore' });
                spawn('taskkill', ['/f', '/im', 'node.exe'], { stdio: 'ignore' });
            }
        });

        
        globalShortcut.register('CommandOrControl+Shift+Alt+R', () => {
            // // // // // console.log('Force refresh shortcut pressed');
            if (controlWindow && !controlWindow.isDestroyed()) {
                controlWindow.webContents.session.clearCache();
                controlWindow.webContents.reload();
            }
        });

        ipcMain.handle('force-refresh-controls', () => {
            if (controlWindow && !controlWindow.isDestroyed()) {
                // Clear the window cache
                controlWindow.webContents.session.clearCache();
                
                // Force reload the controls window
                controlWindow.webContents.reload();
                
                // If that doesn't work, recreate the window entirely
                setTimeout(() => {
                    if (controlWindow && !controlWindow.isDestroyed()) {
                        controlWindow.close();
                        createControlWindow();
                    }
                }, 1000);
                
                return { success: true };
            }
            return { success: false };
        });
        
        
        
        // Make sure you still have the other listeners for logging!
        autoUpdater.on('error', (err) => {
        // console.error('Error in auto-updater. ' + err);
        });


        // createMainWindow();
        // globalShortcut.register('CommandOrControl+Shift+Alt+V', () => {
        globalShortcut.register('CommandOrControl+Shift+Alt+D', () => {
            if (isTracking && isInvisible) {
                stopTracking();
                if (!mainWindow || mainWindow.isDestroyed()) {
                    // createMainWindow();
                }

                mainWindow.show();
                mainWindow.focus();
        
                // 4. Create the control window now that the app is visible.
                if (!controlWindow || controlWindow.isDestroyed()) {
                    createControlWindow();
                }
                
                controlWindow.show();
        
                // 5. Officially exit "invisible mode".
                isInvisible = false;
        
            } else {
                // // // // // console.log('Toggling control window visibility.');
                if (controlWindow && !controlWindow.isDestroyed()) {

                    
                    if (controlWindow.isVisible()) {
                        controlWindow.hide();
                    } else {
                        controlWindow.show();
                    }
                }
            }
        });

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createMainWindow();
            }
        });



    });


    async function anonymizeJsonEntry(entry, getAnonymizedText) {
        if (typeof entry === 'string') {
            return await getAnonymizedText(entry);
        }
        if (Array.isArray(entry)) {
            return await Promise.all(entry.map(item => anonymizeJsonEntry(item, getAnonymizedText)));
        }
        if (entry !== null && typeof entry === 'object') {
            const processedObject = {};
            for (const key in entry) {
                if (Object.prototype.hasOwnProperty.call(entry, key)) {
                    processedObject[key] = await anonymizeJsonEntry(entry[key], getAnonymizedText);
                }
            }
            return processedObject;
        }
        // Return numbers, booleans, nulls, etc., as is
        return entry;
    }
    

    ipcMain.handle('factory-reset', () => {
        try {
            // This is the core logic: find and delete the user data folder
            const userDataPath = app.getPath('userData');
            fs.rmSync(userDataPath, { recursive: true, force: true });

            // Relaunch the app to a clean state and quit the current instance
            app.relaunch();
            app.exit();
            return { success: true };
        } catch (error) {
            console.error('Failed to perform factory reset:', error);
            return { success: false, message: error.message };
        }
    });



    function shouldProcessCurrentWindow(context) {
        if (datasetSettings.workOnAllApps) return true;
        if (!datasetSettings.websiteFilters || datasetSettings.websiteFilters.length === 0) return false;
        
        const searchText = `${context.appName || ''} ${context.windowTitle || ''} ${context.url || ''}`.toLowerCase();
        return datasetSettings.websiteFilters.some(filter => {
            const trimmedFilter = filter.trim().toLowerCase();
            if (trimmedFilter === '') return false; // Ignore empty filter lines
            return searchText.includes(trimmedFilter);
        });
    }

    ipcMain.handle('get-replacement-stats', () => {
        return {
            globalEntities: globalEntityMap.size,
            customReplacements: customCounter - 1,
            companyReplacements: globalCompanyCounter - 1,
            personReplacements: globalPersonCounter - 1,
            otherReplacements: Object.values(otherCounters).reduce((sum, count) => sum + count - 1, 0),
            datasetSettings: datasetSettings
        };
    });

    async function startTrackingEnhanced() {
        if (isTracking) return;
        loadFilterLists(); 
        resetEntityMapping();
        // anonymizerWorker.postMessage({ command: 'reset' });

        global.lastCopiedText = clipboard.readText();
        isCurrentlyProcessing = false;

        isTracking = true;
        currentSessionActivities = [];

        const timestamp = Date.now();
        sessionID = `session_${sessionCounter}_${timestamp}`;
        
        startTime = new Date();
        sessionData = {
            sessionID: sessionID,
            sessionNumber: sessionCounter,
            startTime: startTime,
            endTime: null,
            activities: [],
            apps: {}
        };

        keyListener = new GlobalKeyboardListener();

        keyListener.addListener(async (e, down) => {
            if (!isTracking || e.state !== 'DOWN') return;
            
            const context = await getCurrentContext();
            
            if (e.name === 'V' && (down['LEFT CTRL'] || down['RIGHT CTRL'])) {
                // The 'setInterval' has already processed the text.
                //console.log("copting tet ");
                // We just need to read it from the clipboard and log it.
                const processedText = clipboard.readText(); 
                const pasteStage = latestClipboardContext?.lastProcessingStage || 'unknown';

                captureActivity('paste', {
                    text: processedText,
                    timestamp: new Date(),
                    sessionID: sessionID,
                    sessionNumber: sessionCounter,
                    // contentType: 'processed', 
                    contentType: pasteStage, // Will be 'miniMode' or 'extraMode' or 'final'
                    ...context
                });
            
                return; // Stop this function, let the default paste happen
            }
            
            // Record other keystrokes
            if (e.name) {
                captureActivity('keystroke', { 
                    key: e.name, 
                    sessionID: sessionID,
                    sessionNumber: sessionCounter,
                    ...context 
                });
            }
        });

        // Start mouse tracking for this session
        startMouseTracking();
        
        // console.log(`✅ Session #${sessionCounter} tracking started successfully`);
    }
    ipcMain.handle('print-separated-reports', async (event, sessionId) => {
        try {
            // Get the breakdown of all app/window combinations
            const breakdown = await new Promise(resolve => {
                ipcMain.handleOnce('get-session-app-breakdown', () => {
                    const sessionData = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, sessionId)));
                    // ... (use the breakdown logic from above)
                    resolve(breakdown);
                });
            });
            
            if (!mainWindow || mainWindow.isDestroyed()) {
                createMainWindow();
                await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
            }
            
            // Send separated data for each app/window combination
            mainWindow.show();
            mainWindow.webContents.send('generate-separated-reports', {
                sessionId,
                breakdown
            });
            
            await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));
            mainWindow.webContents.send('trigger-pdf-generation');
            
            return { success: true };
        } catch (error) {
            // console.error('Error generating separated reports:', error);
            return { success: false };
        }
    });

    ipcMain.handle('print-session', async (event, sessionId) => {
        if (!mainWindow || mainWindow.isDestroyed()) {
            // // // // // console.log('Dashboard window not found, creating it for printing...');
            createMainWindow();
            // Wait for the new window to fully load its content
            await new Promise(resolve => mainWindow.webContents.once('did-finish-load', resolve));
            // // // // // console.log('Dashboard window created and ready for printing.');
        }

        try {
            // Find the specific session file
            const sessionFilePath = path.join(SESSIONS_DIR, sessionId);
            if (!fs.existsSync(sessionFilePath)) {
                return { success: false, message: 'Session file not found.' };
            }
            
            const sessionDataToPrint = JSON.parse(fs.readFileSync(sessionFilePath));

            // // // // // console.log(`Sending print command for session: ${sessionDataToPrint.sessionID}`);
            
            mainWindow.show(); // Make sure the window is visible
            
            // Send the data to the dashboard and wait for it to confirm it's ready
            mainWindow.webContents.send('generate-report', sessionDataToPrint);
            
            // Wait for the renderer to signal that the report is rendered
            await new Promise(resolve => ipcMain.once('report-ready-for-pdf', resolve));

            // Now, tell the dashboard to create the PDF/print
            mainWindow.webContents.send('trigger-pdf-generation');

            return { success: true };

        } catch (error) {
            // console.error('Error in print-session handler:', error);
            return { success: false, message: 'Failed to process print command.' };
        }
    });



    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') {
            app.quit();
        }
    });

    app.on('will-quit', (event) => {

        event.preventDefault();

        if (anonymizerWorker) {
            anonymizerWorker.terminate();
            anonymizerWorker = null;
        }



        globalShortcut.unregisterAll();
        if (keyListener) {
            keyListener.kill();
            keyListener = null;
        }
        BrowserWindow.getAllWindows().forEach(window => {
            if (!window.isDestroyed()) {
                window.destroy();
            }
        });

        setTimeout(() => {
            app.exit(0);
        }, 100);
    });



    ipcMain.handle('undo-replacement', (event, replacementToUndo) => {
        // Safety check: Do nothing if the renderer didn't send a valid object.
        if (!replacementToUndo || !replacementToUndo.original || !replacementToUndo.replacement) {
            console.error('[UNDO] Failed: Invalid replacement object received.');
            return { success: false };
        }

        // --- The New, Robust Logic ---
        // 1. Read the text DIRECTLY from the system clipboard.
        const currentClipboardText = clipboard.readText();

        // 2. Create a global regex for the placeholder to replace all instances.
        const escapedPlaceholder = replacementToUndo.replacement.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escapedPlaceholder, 'g');
        
        // 3. Revert the text by replacing the placeholder with the original word.
        const revertedText = currentClipboardText.replace(regex, replacementToUndo.original);

        // 4. Write the newly reverted text back to the system clipboard.
        clipboard.writeText(revertedText);

        // 5. CRITICAL: Update our internal state variable to match the clipboard.
        // This prevents the app from immediately re-processing the reverted text.
        global.lastCopiedText = revertedText;

        // --- Now, update the UI's context variable ---
        // This ensures the UI list and preview will refresh correctly.
        if (latestClipboardContext && Array.isArray(latestClipboardContext.replacements)) {
            // Find and remove the undone item from the context's replacement list.
            const index = latestClipboardContext.replacements.findIndex(
                r => r.original === replacementToUndo.original && r.replacement === replacementToUndo.replacement
            );
            if (index > -1) {
                latestClipboardContext.replacements.splice(index, 1);
            }
            
            // Update the context's text to match the new clipboard state.
            latestClipboardContext.processedText = revertedText;
        }

        // --- Finally, send the updated context back to the controls window ---
        if (controlWindow && !controlWindow.isDestroyed()) {
            controlWindow.webContents.send('new-replacements', {
                replacements: latestClipboardContext ? latestClipboardContext.replacements : [],
                processedText: revertedText,
                unmatchedOrganizations: latestClipboardContext ? latestClipboardContext.unmatchedOrganizations : []
            });
        }
        
        //console.log(`[UNDO] Reverted '${replacementToUndo.replacement}' back to '${replacementToUndo.original}'.`);
        return { success: true };
    });


    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createMainWindow();
            createControlWindow();
        }
    });

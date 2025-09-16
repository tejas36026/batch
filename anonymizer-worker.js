// anonymizer-worker.js

const { parentPort, workerData } = require('worker_threads');
const nlp = require('compromise');
const { spawn, ChildProcess } = require('child_process');

const levenshtein = require('fast-levenshtein');
const fs = require('fs');
let currentDatasetSettings = {
    performComparison: true,
    useLargeDataset: false,
    useSmallDataset: true,
    useMiniMode: true,
    useExtraMode: true,
    useDeepScan: false,
    customEntries: [],
    workOnAllApps: false,
    websiteFilters: []
};

const {
    companiesFilePath,
    companiesSmallFilePath,
    namesFileLinesPath,
    companiesSmallPlusFilePath, // <<< ADD THIS

    allTxtPath // <<< ADD THIS

} = workerData;


// ADD THIS FUNCTION at the top of anonymizer-worker.js:
function applyReplacements(text, entityMap) {
    let processedText = text;
    const sortedEntities = Array.from(entityMap.keys()).sort((a, b) => b.length - a.length);
    
    for (const entity of sortedEntities) {
        if (entity.length > 1000) continue; // Skips entities that are too long to be a word.

        const placeholder = entityMap.get(entity);
        const escapedEntity = entity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`\\b${escapedEntity}\\b`, 'gi');
        processedText = processedText.replace(regex, placeholder);
    }
    return processedText;
}

const companiesFileLines = fs.existsSync(companiesFilePath) ? fs.readFileSync(companiesFilePath, 'utf8').split('\n') : [];
const companiesSmallFileLines = fs.existsSync(companiesSmallFilePath) ? fs.readFileSync(companiesSmallFilePath, 'utf8').split('\n') : [];
const namesFileLines = fs.existsSync(namesFileLinesPath) ? fs.readFileSync(namesFileLinesPath, 'utf8').split('\n') : [];
const forbiddenWords = new Set(fs.existsSync(allTxtPath) ? fs.readFileSync(allTxtPath, 'utf8').split('\n').map(w => w.trim().toLowerCase()).filter(Boolean) : []);

const companiesSmallPlusFileLines = fs.existsSync(companiesSmallPlusFilePath) ? fs.readFileSync(companiesSmallPlusFilePath, 'utf8').split('\n') : [];
const allCompanyLinesForSet = [
    ...companiesSmallFileLines
];

const companySet = new Set(allCompanyLinesForSet.map(line => line.trim().toLowerCase()).filter(Boolean));
const nameSet = new Set(namesFileLines.map(line => line.trim().toLowerCase()).filter(Boolean));


parentPort.on('message', async (data) => {

    
    if (data.command === 'reset') {
        // Reset all worker state
        globalEntityMap = new Map();
        
        globalPersonCounter = 1;
        globalCompanyCounter = 1;
        extraCounter = 1;
        customCounter = 1;
        otherCounters = {};
        return;
    }


    if (data.command === 'updateSettings') {
        // Store the updated settings in the worker
        currentDatasetSettings = data.datasetSettings;

        return;
    }


    const { text, datasetSettings, responseEvent } = data
    workerData.responseEvent = responseEvent; 

    // Perform the heavy computation
    const result = await anonymizeTextInWorker(text, datasetSettings);
    // await anonymizeTextInWorker(text, datasetSettings);

    // Send the result back to the main thread
    // parentPort.postMessage(result);

});


async function anonymizeTextInWorker(originalText, datasetSettings) {
    // These variables are reset for each run to ensure statelessness
    let globalEntityMap = new Map();
    let globalPersonCounter = 1;
    let globalCompanyCounter = 1;
    let extraCounter = 1; // <<< ADD COUNTER FOR EXTRA NOUNS
    let customCounter = 1;
    let otherCounters = {};
    
    const postResult = (result) => {
        if (workerData.responseEvent) {
            parentPort.postMessage({ ...result, responseEvent: workerData.responseEvent });
        } else {
            parentPort.postMessage(result);
        }
    };
    

    const result = {
        processedText: originalText,
        replacements: [],
        unmatchedOrganizations: [],
        allDetectedEntities: [] // <<< NEW: To hold the raw NLP output for the UI
    };


    if (!originalText || typeof originalText !== 'string') {
        result.processedText = '';
        postResult({ ...result, status: 'final' }); // Send final result immediately
        return;
    }


    datasetSettings.customEntries.forEach(entry => {
        const regex = new RegExp(`\\b${entry.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
        result.processedText = result.processedText.replace(regex, (match) => {
            let placeholder;
            if (entry.type === 'company') {
                placeholder = `companylabel_${customCounter++}`;
            } else if (entry.type === 'person') {
                placeholder = `personlabel_${customCounter++}`;
            } else {
                if (!otherCounters[entry.label]) otherCounters[entry.label] = 1;
                placeholder = `${entry.label}label_${otherCounters[entry.label]++}`;
            }
            result.replacements.push({ original: match, replacement: placeholder });
            return placeholder;
        });
    });

    if (datasetSettings.useMiniMode) {
        // ////console.log('result.processedText :>> ', result.processedText);
        ////console.log("minimode started");
        const doc = nlp(result.processedText);
        const organizations = doc.organizations().out('array');
        const people = doc.people().out('array');
        const nouns = doc.nouns().out('array');

        const allEntities = [
            ...organizations.map(org => ({ text: org, type: 'Organization' })),
            ...people.map(p => ({ text: p, type: 'Person' }))
        ];

        for (const entity of allEntities) {
            if (globalEntityMap.has(entity.text)) continue;

            const cleanedEntity = entity.text.replace(/\(.*\)|\[.*\]|\{.*\}/g, '').replace(/'s|[{}()\[\]]/g, '').trim().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');

            if (cleanedEntity.length < 2) continue;

            const words = cleanedEntity.toLowerCase().split(/\s+/).filter(Boolean);
            const wordCount = words.length;
            let isForbidden = false;

            // Your filtering logic for all.txt
            if (wordCount === 1) {
                if (forbiddenWords.has(words[0])) {
                    isForbidden = true;
                }
            } else if (wordCount === 2) {
                if (forbiddenWords.has(words[0]) && forbiddenWords.has(words[1])) {
                    isForbidden = true;
                }
            }
            if (!isForbidden) {
                // //console.log('Processing (not removed):', cleanedEntity);

                if (entity.type === 'Organization') {
                    //console.log("]]]]]]]]]]]]]]]]]]]]]");
                    globalEntityMap.set(entity.text, `company_${globalCompanyCounter++}`);
                } else { // Person
                    //console.log(";;;;;;;;;;;;;;;;;;;;;;;");
                    globalEntityMap.set(entity.text, `person_${globalPersonCounter++}`);
                    //console.log('entity.text :>> ', entity.text);
                }
            }
            
        }
    } 
    
    if (datasetSettings.useLargeDataset || datasetSettings.useSmallDataset) {
        //console.log('datasetSettings.useSmallDataset :>> ', datasetSettings.useSmallDataset);
        //console.log('datasetSettings.useLargeDataset :>> ', datasetSettings.useLargeDataset);
        const doc = nlp(result.processedText); 
        const organizations = doc.organizations().out('array');
        const people = doc.people().out('array');
        const nouns1 = doc.nouns()
                // ADD THESE TWO LINES TO SEE THE EXTRACTED ENTITIES
                //console.log('All Extracted Organizations:', organizations);
                //console.log('All Extracted People:', people);
        
        // //console.log('organizations :>> ', organizations);
        // //console.log('people  :>> ', people );

        // const datasetToUse = datasetSettings.performComparison ? [...(datasetSettings.useLargeDataset ? companiesFileLines : []), ...(datasetSettings.useSmallDataset ? companiesSmallFileLines : [])] : [];
        const datasetToUse = datasetSettings.performComparison ? [...(datasetSettings.useLargeDataset ? companiesFileLines : []), ...(datasetSettings.useSmallDataset ? companiesSmallFileLines : []), ...companiesSmallPlusFileLines] : [];

        for (const originalNlpResult of organizations) {
            // const cleanedString = originalNlpResult.replace(/\(.*\)|\[.*\]|\{.*\}/g, '').replace(/'s|[{}()\[\]]/g, '').trim().replace(/^&|&$/g, '');
            const cleanedString = originalNlpResult.replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}|[\[({]\w+|\w+[\])}]/g, '').replace(/'s/g, '').trim().replace(/^&|&$/g, '');

            // //console.log('cleanedString :>> ', cleanedString);
            const potentialCompanies = cleanedString.split(',').map(name => name.trim()).filter(Boolean); 
            for (const company of potentialCompanies) {
                if (company.length < 3 || globalEntityMap.has(company)) continue;

                let isMatched = false; // <<< Use a flag to track if a match is found
                
                const SIMILARITY_THRESHOLD = company.trim().split(/\s+/).length === 1 ? 1.0 : 0.55;
                const detectedCompany = company.toLowerCase();
                let bestMatch = { index: -1, score: 0 };

                for (let i = 0; i < datasetToUse.length; i++) {
                    const fileLine = datasetToUse[i];
                    const variations = fileLine.split(',').map(v => v.trim().toLowerCase());
                    if (!variations[0]) continue;

                    for (const variant of variations) {
                        if (!variant) continue;
                        const distance = levenshtein.get(detectedCompany, variant);
                        const similarity = 1 - (distance / Math.max(detectedCompany.length, variant.length));
                        if (similarity > bestMatch.score) {
                            bestMatch = { index: i, score: similarity };
                        }
                    }
                }

                if (bestMatch.score >= SIMILARITY_THRESHOLD) {
                    const fullMatchingLine = datasetToUse[bestMatch.index]?.trim();
                    const canonicalCompanyName = fullMatchingLine?.split(',')[0].trim();
                    
                    if (canonicalCompanyName && (company.length / canonicalCompanyName.length) >= 0.5) {
                        const companyLineNumber = bestMatch.index + 1;
                        // globalEntityMap.set(company, `company_${globalCompanyCounter++}_line${companyLineNumber}_${canonicalCompanyName}`);
                        //console.log("55555555555555555");

                     
                        globalEntityMap.set(company, `company_${globalCompanyCounter++}`);
//console.log('company :>> ', company);
                        isMatched = true; // <<< Set the flag to true on a successful match
                    }
                }

                // If, after all checks, no valid match was found, add it to the unmatched list.
                if (!isMatched) {
                    result.unmatchedOrganizations.push(company);
                }
            }
        }

        // Process people using a for...of loop for consistency
        for (const name of people) {
            if (!globalEntityMap.has(name)) {
                const nameLineNumber = namesFileLines.findIndex(line => line.trim().toLowerCase() === name.toLowerCase()) + 1;
                if (nameLineNumber > 0) {
                    //console.log("666666666666666");

                    // globalEntityMap.set(name, `person_${globalPersonCounter++}_line${nameLineNumber}`);
                    globalEntityMap.set(name, `person_${globalPersonCounter++}`);
//console.log('name :>> ', name);
                
                }
            }
        }
    }


    
    if (datasetSettings.useDeepScan) {


        //console.log("deepscan started ");
        const doc = nlp(result.processedText);
        const allNouns = doc.nouns().out('array');

        // STAGE 1: Collect all unique, valid nouns that need processing.
        // This avoids processing the same word multiple times.
        const nounsToProcess = new Set();
        // This map helps us remember the original casing (e.g., "Apple") from the cleaned version ("apple").
        const cleanToOriginalNounMap = new Map();

        for (const noun of allNouns) {
            if (/^(company|person|extra|[^_]+label)_/.test(noun)) continue;

            if (/\s|[.,()\[\]]/.test(noun)) continue;

            // Skip if it has already been categorized by another mode.
            if (globalEntityMap.has(noun)) {
                continue;
            }

            const cleanedNoun = noun
                // First, remove common patterns and possessives
                .replace(/'s\b/g, '')
                .replace(/\[.*?\]/g, '')
                .replace(/\(.*?\)/g, '')
                .replace(/\{.*?\}/g, '')
                // Next, aggressively remove all characters that are not letters, numbers, hyphens, or spaces
                .replace(/[^\w\s-]/g, '')
                .trim()
                // CRITICAL FIX: Remove any lingering non-word characters from the start or end (like a trailing hyphen)
                .replace(/^[^\w]+|[\W_]+$/gi, '')
                .toLowerCase();
                const words = cleanedNoun.split(/\s+/).filter(Boolean);
                const wordCount = words.length;
    
                // Rule 1: Immediately discard if it's an obviously bad phrase (too long or empty).
                if (wordCount === 0 || wordCount > 3) {
                    continue;
                }
    
                // Rule 2: Apply different logic based on the number of words.
                let isForbiddenPhrase = false;
                if (wordCount === 1) {
                    // For a single word, it must not be in the forbidden list.
                    if (cleanedNoun.length < 2 || forbiddenWords.has(words[0])) {
                        isForbiddenPhrase = true;
                    }
                } else if (wordCount === 2) {
                    // For two words, we discard it ONLY if BOTH are common words.
                    // This keeps "San Francisco" but discards "the world".
                    if (forbiddenWords.has(words[0]) && forbiddenWords.has(words[1])) {
                        isForbiddenPhrase = true;
                    }
                } else if (wordCount === 3) {
                    // For three words, discard if 2 or more are common words.
                    // This keeps "University of California" but discards "end of the".
                    const forbiddenCount = words.filter(word => forbiddenWords.has(word)).length;
                    if (forbiddenCount >= 2) {
                        isForbiddenPhrase = true;
                    }
                }
    
                if (isForbiddenPhrase) {
                    continue;
                }
    
            
            // If this is a new, valid noun, add it to our batch.
            if (!cleanToOriginalNounMap.has(cleanedNoun)) {
                nounsToProcess.add(cleanedNoun);
                cleanToOriginalNounMap.set(cleanedNoun, noun); // Store original casing
            }
        }

        // STAGE 2: Batch process all collected nouns.
        // The order of these loops is important as it sets the priority.

        // Batch 2a: Find all companies in the set.
        for (const cleanedNoun of nounsToProcess) {
            if (companySet.has(cleanedNoun)) {
                const originalNoun = cleanToOriginalNounMap.get(cleanedNoun);
                //console.log("777777777777777");

                globalEntityMap.set(originalNoun, `company_${globalCompanyCounter++}`);
                //console.log('originalNoun_company :>> ', originalNoun);
                nounsToProcess.delete(cleanedNoun); // Remove it so it's not processed again.
            }
        }

        // Batch 2b: From the remainder, find all people.
        for (const cleanedNoun of nounsToProcess) {
            if (nameSet.has(cleanedNoun)) {
                const originalNoun = cleanToOriginalNounMap.get(cleanedNoun);
                //console.log("88888888888888888");

                globalEntityMap.set(originalNoun, `person_${globalPersonCounter++}`);
                //console.log('originalNoun+person :>> ', originalNoun);
                nounsToProcess.delete(cleanedNoun); // Remove it.
            }
        }

        // Batch 2c: Anything left in the set is an 'extra'.
        for (const cleanedNoun of nounsToProcess) {
            const originalNoun = cleanToOriginalNounMap.get(cleanedNoun);
            //console.log("99999999999999999");

            globalEntityMap.set(originalNoun, `extra_${extraCounter++}`);
            //console.log('originalNoun_extra :>> ', originalNoun);
        }


    }


    if (!workerData.responseEvent) {
        const deepScanResult = {
            processedText: applyReplacements(result.processedText, globalEntityMap),
            replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
            unmatchedOrganizations: result.unmatchedOrganizations,
            status: 'deepScan_complete'
        };
        parentPort.postMessage(deepScanResult);
    }
    


    const deepScanResult = {
        processedText: applyReplacements(result.processedText, globalEntityMap),
        replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
        unmatchedOrganizations: result.unmatchedOrganizations,
        status: 'deepScan_complete'
    };
    
    
    parentPort.postMessage(deepScanResult);
    // postResult(deepScanResult);




    const keepWords = new Set(
        fs.readFileSync(allTxtPath, 'utf8')
          .split('\n')
          .map(extra_3 => extra_3.trim().toLowerCase())
          .filter(extra_3 => extra_3.length > 0)
    );
    
    if (!workerData.responseEvent) {
        const miniModeResult = {
            processedText: applyReplacements(result.processedText, globalEntityMap),
            replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
            unmatchedOrganizations: result.unmatchedOrganizations,
            status: 'miniMode_complete'
        };
        parentPort.postMessage(miniModeResult);
    }



    // // //console.log('Keep words loaded:', keepWords.size);
    // // //console.log('Sample keep words:', Array.from(keepWords).slice(0, 10));
    const miniModeResult = {
        processedText: applyReplacements(result.processedText, globalEntityMap), // APPLY REPLACEMENTS
        replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
        unmatchedOrganizations: result.unmatchedOrganizations,
        status: 'miniMode_complete'
    };
    // parentPort.postMessage(miniModeResult);
    // postResult(miniModeResult);
    if (!workerData.responseEvent) {
        const miniModeResult = {
            processedText: applyReplacements(result.processedText, globalEntityMap),
            replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
            unmatchedOrganizations: result.unmatchedOrganizations,
            status: 'miniMode_complete'
        };
        parentPort.postMessage(miniModeResult);
    }
    



if (datasetSettings.useExtraMode) {

    //console.log("extra mode ");
    const doc = nlp(result.processedText); 
    const existingEntities = new Set(doc.people().union(doc.organizations()).out('array'));     
    const allNouns = doc.nouns().out('array');
    const capitalizedWords = result.processedText.match(/\b[A-Z][a-z]+\b/g) || [];
    
    for (const capWord of capitalizedWords) {
        if (existingEntities.has(capWord) || globalEntityMap.has(capWord)) continue;
        
        const lowerCapWord = capWord.toLowerCase();
        
        // Check against company datasets
        const companyMatch = [...companiesFileLines, ...companiesSmallFileLines, ...companiesSmallPlusFileLines]
            .findIndex(line => line.trim().toLowerCase() === lowerCapWord);
            
        if (companyMatch !== -1) {
            // globalEntityMap.set(capWord, `company_${globalCompanyCounter++}_line${companyMatch + 1}_cap`);
            //console.log("0000000000000000000");
//console.log("extra mode company added");
            globalEntityMap.set(capWord, `company_${globalCompanyCounter++}`);

            continue;
        }
        
        // Check against names dataset
        const nameMatch = namesFileLines.findIndex(line => line.trim().toLowerCase() === lowerCapWord);
        
        if (nameMatch !== -1) {
            // globalEntityMap.set(capWord, `person_${globalPersonCounter++}_line${nameMatch + 1}_cap`);
            //console.log("------------------");

            globalEntityMap.set(capWord, `person_${globalPersonCounter++}`);
//console.log('capWord :>> ', capWord);
            continue;
        }
    }
    // //console.log('All nouns found:', allNouns.length);
    // //console.log('Sample nouns:', allNouns.slice(0, 10));
    
    for (const noun of allNouns) {
        // Skip if already processed or is a known entity
        if (existingEntities.has(noun) || globalEntityMap.has(noun)) {
            continue;
        }
        if (/\s|\.|\[|\]/.test(noun)) continue; // <<< PASTE THE LINE HERE

        const cleanedNoun = noun.replace(/'s\b/g, '')
        
            .replace(/\[.*?\]/g, '')
            .replace(/\(.*?\)/g, '')
            .replace(/\{.*?\}/g, '')            
            .replace(/[^\w\s-]/g, '')
            .trim()
            .replace(/^[^\w]+|[\W_]+$/gi, '')
            .toLowerCase();

        if (cleanedNoun.length < 3) {
            continue;
        }

        const words = cleanedNoun.split(/\s+/).filter(Boolean);
        const wordCount = words.length;
        let shouldKeep = false;

        if (wordCount === 1) {
            const singleWord = words[0];
            const SIMILARITY_THRESHOLD = 0.85;

            for (const keepWord of keepWords) {
                if (Math.abs(keepWord.length - singleWord.length) > 2) {
                    continue;
                }

                const distance = levenshtein.get(singleWord, keepWord);
                const similarity = 1 - (distance / Math.max(singleWord.length, keepWord.length));

                if (similarity >= SIMILARITY_THRESHOLD) {
                    shouldKeep = true;
                    break;
                }
            }
        } else if (wordCount === 2) {
            if (keepWords.has(words[0]) || keepWords.has(words[1])) {
                shouldKeep = true;
            }
        } else if (wordCount >= 3) {
            const foundCount = words.filter(word => keepWords.has(word)).length;
            if (foundCount >= 1) {
                shouldKeep = true;
            }
        }

        if (shouldKeep) {
            continue;
        }

        let isMatched = false;

        // Check company matches
        const exactCompanyMatchIndex = [...companiesFileLines, ...companiesSmallFileLines].findIndex(line => line.trim().toLowerCase() === cleanedNoun);

        if (exactCompanyMatchIndex !== -1) {
            // const placeholder = `company_${globalCompanyCounter++}_line${exactCompanyMatchIndex + 1}`;
            const placeholder = `company_${globalCompanyCounter++}`;
            //console.log("=================");

            globalEntityMap.set(noun, placeholder); // Use original noun, not cleaned
            // //console.log(`[Extra Mode Exact Match] Noun "${noun}" found in main company lists. Treated as Organization: ${placeholder}`);
            isMatched = true;
        }

        if (!isMatched) {
            const SIMILARITY_THRESHOLD = 0.85;
            let bestMatch = { index: -1, score: 0 };

            companiesSmallPlusFileLines.forEach((fileLine, index) => {
                const plusCompany = fileLine.trim().toLowerCase();
                if (!plusCompany) return;

                const distance = levenshtein.get(cleanedNoun, plusCompany);
                const similarity = 1 - (distance / Math.max(cleanedNoun.length, plusCompany.length));

                if (similarity > bestMatch.score) {
                    bestMatch = { index: index, score: similarity };
                }
            });

            if (bestMatch.score >= SIMILARITY_THRESHOLD) {
                // const placeholder = `company_${globalCompanyCounter++}_line${bestMatch.index + 1}_plus`;
                const placeholder = `company_${globalCompanyCounter++}`;
                //console.log("[[[[[[[[[[[[[[[[[[[[[[[");

                globalEntityMap.set(noun, placeholder); // Use original noun
                // //console.log(`[Extra Mode Fuzzy Match] Noun "${noun}" matched in companiessmallplus.txt (Score: ${bestMatch.score.toFixed(2)}). Treated as Organization: ${placeholder}`);
                isMatched = true;
            }
        }

        if (!isMatched) {
            const nameMatchIndex = namesFileLines.findIndex(line => line.trim().toLowerCase() === cleanedNoun);
            if (nameMatchIndex !== -1) {
                // const placeholder = `person_${globalPersonCounter++}_line${nameMatchIndex + 1}`;
                const placeholder = `person_${globalPersonCounter++}`;
//console.log('placeholder :>> ', placeholder);
                globalEntityMap.set(noun, placeholder); // Use original noun
                // //console.log(`[Extra Mode Match] Noun "${noun}" found in names list. Treated as Person: ${placeholder}`);
                isMatched = true;
            }
        }

    }
}
    
    
    else {
    //     // If no extraMode, send final result
        const finalResult = {
            processedText: result.processedText,
            replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
            unmatchedOrganizations: result.unmatchedOrganizations,
            status: 'final'
        };
        parentPort.postMessage(finalResult);

    }


    if (!workerData.responseEvent) {
        const extraModeResult = {
            processedText: applyReplacements(result.processedText, globalEntityMap),
            replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
            unmatchedOrganizations: result.unmatchedOrganizations,
            status: 'extraMode_complete'
        };
        parentPort.postMessage(extraModeResult);
    }


    const extraModeResult = {
        processedText: applyReplacements(result.processedText, globalEntityMap), // APPLY REPLACEMENTS
        replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
        unmatchedOrganizations: result.unmatchedOrganizations,
        status: 'extraMode_complete'
    };
    // parentPort.postMessage(extraModeResult);
    if (!workerData.responseEvent) {
        const extraModeResult = {
            processedText: applyReplacements(result.processedText, globalEntityMap),
            replacements: Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement })),
            unmatchedOrganizations: result.unmatchedOrganizations,
            status: 'extraMode_complete'
        };
        parentPort.postMessage(extraModeResult);
    }

    
    // postResult(extraModeResult);


    // for (const [original, replacement] of globalEntityMap.entries()) {
    //     result.replacements.push({ original, replacement });
    // }

    // const sortedEntities = Array.from(globalEntityMap.keys()).sort((a, b) => b.length - a.length);
    // for (const entity of sortedEntities) {
    //     const placeholder = globalEntityMap.get(entity);
    //     const escapedEntity = entity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    //     const regex = new RegExp(`(?<!company_\\d+_line\\d+[^\\s]*)\\b${escapedEntity}\\b(?!-)`, 'gi');
    //     result.processedText = result.processedText.replace(regex, (match) => {
    //         result.replacements.push({ original: match, replacement: placeholder });
    //         return placeholder;
    //     });
    // }


    // return result;

    const finalProcessedText = applyReplacements(result.processedText, globalEntityMap);

    // 2. Create a clean list of replacements for the UI.
    const finalReplacements = Array.from(globalEntityMap.entries()).map(([original, replacement]) => ({ original, replacement }));

    // 3. Construct the single, final result object.
    const finalResult = {
        processedText: finalProcessedText,
        replacements: finalReplacements,
        unmatchedOrganizations: result.unmatchedOrganizations,
        status: 'final' // The only status the file processor is waiting for.
    };


    // 4. Send this one complete message back to the main process.
    // parentPort.postMessage(finalResult);

    postResult(finalResult);


    // postResult(finalResult);

    // The function now has a clean exit and doesn't need to return anything.
    return;

}

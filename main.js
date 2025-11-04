import Orchestrator from './Orchestrator.js';
import Planner from './Planner.js';
import Coder from './Coder.js';
import Debugger from './Debugger.js';
import Gemini from './Gemini.js';

document.addEventListener('DOMContentLoaded', function () {
    // --- AGENT & API SETUP ---
    const orchestrator = new Orchestrator();
    const planner = new Planner();
    const coder = new Coder();
    const debuggerAgent = new Debugger();
    const gemini = new Gemini();

    // --- STATE MANAGEMENT (VFS children are now arrays) ---
    let masterState = {
        fileSystem: {
            'root': {
                type: 'folder',
                name: 'root',
                children: [
                    { type: 'file', name: 'index.html', content: '<h1>Hello World</h1>' },
                    {
                        type: 'folder',
                        name: 'src',
                        children: [
                            { type: 'file', name: 'app.js', content: 'console.log("hello");' }
                        ]
                    }
                ]
            }
        },
        chatHistory: { orchestrator: [], planner: [], coder: [], debugger: [] },
        checkpoints: [],
        settings: {
            apiKeys: [
                "AIzaSyCWbMLmUUb5m3jSEN0-gXwBaB8oYp5ht5M",
                "AIzaSyCWbMLmUUb5m3jSEN0-gXwBaB8oYp5ht5M",
                "AIzaSyDVkfmsGoBO8EDC6ILHg0LwlgGNVG-IfjE"
            ]
        },
        activeFile: null,
        missionLog: []
    };

    // --- DOM ELEMENTS ---
    const fileStructurePanel = document.getElementById('file-structure-panel');
    const saveProjectBtn = document.getElementById('save-project');
    const loadProjectInput = document.getElementById('load-project');
    const settingsBtn = document.getElementById('settings-btn');
    const settingsModal = document.getElementById('settings-modal');
    const closeBtn = document.querySelector('.close-btn');
    const apiKeysList = document.getElementById('api-keys-list');
    const newApiKeyInput = document.getElementById('new-api-key');
    const addApiKeyBtn = document.getElementById('add-api-key-btn');
    const codeEditorPanel = document.getElementById('code-editor-panel');
    const missionPromptInput = document.getElementById('mission-prompt-input');
    const startMissionBtn = document.getElementById('start-mission-btn');
    const stopRestoreBtn = document.getElementById('stop-restore-btn');
    const activityFeed = document.getElementById('activity-feed');
    const agentChatsContainer = document.getElementById('agent-chats');
    const resizerLeft = document.getElementById('resizer-left');
    const resizerRight = document.getElementById('resizer-right');
    const panelLeft = document.getElementById('file-structure-panel');
    const panelMid = document.getElementById('code-editor-panel');
    const panelRight = document.getElementById('ai-mission-control-panel');

    // --- CODEMIRROR SETUP ---
    codeEditorPanel.innerHTML = '';
    const editor = CodeMirror(codeEditorPanel, {
        value: "// Select a file to start editing",
        lineNumbers: true,
        mode: "javascript",
        theme: "default"
    });
    editor.on('change', () => {
        if (masterState.activeFile) {
            const file = findNodeByPath(masterState.activeFile);
            if(file) file.content = editor.getValue();
        }
    });

    // --- MISSION CONTROL ---
    startMissionBtn.addEventListener('click', startMission);
    stopRestoreBtn.addEventListener('click', restoreCheckpoint);

    async function startMission() {
        const userPrompt = missionPromptInput.value;
        if (!userPrompt) return alert("Please enter a mission prompt.");

        createCheckpoint();
        logActivity('System', 'Checkpoint created. Mission started.');
        startMissionBtn.disabled = true;
        stopRestoreBtn.disabled = false;

        logToAgentChat('orchestrator', 'user', `New mission: ${userPrompt}`);
        const planJson = await gemini.call(masterState.settings.apiKeys, planner.systemPrompt, userPrompt);
        const plan = JSON.parse(planJson);
        logToAgentChat('orchestrator', 'model', `Received plan: ${JSON.stringify(plan, null, 2)}`);

        for (const task of plan) {
            logActivity(task.action, task.path);
            const code = task.action !== 'DELETE_FILE' && task.action !== 'RENAME_FILE' ? await gemini.call(masterState.settings.apiKeys, coder.systemPrompt, task) : null;
            if(code) logToAgentChat('coder', 'model', `Wrote code for ${task.path}:\n${code}`);

            const review = { status: 'approved' }; // Mocking debugger approval
            if (review.status === 'approved') {
                applyVfsChange(task, code);
                renderFileTree();
            } else {
                logActivity('System', 'Code rejected. Mission stopped.');
                break;
            }
        }

        logActivity('System', 'Mission complete.');
        startMissionBtn.disabled = false;
    }

    // --- VFS & CHECKPOINT LOGIC (REFACTORED) ---
    function findNodeByPath(path, parentNode = masterState.fileSystem.root) {
        if (!path) return parentNode;
        const parts = path.split('/');
        let currentNode = parentNode;
        for (const part of parts) {
            if (currentNode && currentNode.type === 'folder' && Array.isArray(currentNode.children)) {
                const found = currentNode.children.find(c => c.name === part);
                if (found) {
                    currentNode = found;
                } else {
                    return null; // Not found
                }
            } else {
                return null; // Not a folder or invalid structure
            }
        }
        return currentNode;
    }

    function applyVfsChange(task, content) {
        const pathParts = task.path.split('/');
        const fileName = pathParts.pop();
        const parentPath = pathParts.join('/');
        const parentNode = findNodeByPath(parentPath);

        if (!parentNode || parentNode.type !== 'folder') {
            logActivity('Error', `Invalid parent path: ${parentPath}`);
            return;
        }

        const childIndex = parentNode.children.findIndex(c => c.name === fileName);

        switch (task.action) {
            case 'CREATE_FILE':
                if (childIndex !== -1) {
                    logActivity('Error', `File already exists: ${task.path}`);
                    return;
                }
                parentNode.children.push({ type: 'file', name: fileName, content: content });
                break;
            case 'UPDATE_FILE':
                if (childIndex === -1) {
                    logActivity('Error', `File not found for update: ${task.path}`);
                    return;
                }
                parentNode.children[childIndex].content = content;
                break;
            case 'DELETE_FILE':
                 if (childIndex === -1) {
                    logActivity('Error', `File not found for delete: ${task.path}`);
                    return;
                }
                parentNode.children.splice(childIndex, 1);
                break;
            case 'RENAME_FILE':
                if (childIndex === -1 || !task.new_path) {
                    logActivity('Error', `File not found or new_path missing for rename: ${task.path}`);
                    return;
                }
                parentNode.children[childIndex].name = task.new_path.split('/').pop();
                break;
            default:
                logActivity('Error', `Unknown VFS action: ${task.action}`);
        }
    }

    function createCheckpoint() {
        masterState.checkpoints.push(JSON.parse(JSON.stringify(masterState)));
    }

    function restoreCheckpoint() {
        if (masterState.checkpoints.length === 0) return alert("No checkpoint to restore.");
        masterState = masterState.checkpoints.pop();
        renderAll();
        logActivity('System', 'Project restored to checkpoint.');
        startMissionBtn.disabled = false;
        stopRestoreBtn.disabled = true;
    }

    // --- UI RENDERING (REFACTORED for array-based VFS) ---
    function renderAll() {
        renderFileTree();
        renderActivityFeed();
        renderAgentChats();
        editor.setValue("// Select a file to start editing");
    }

    function renderFileTree() {
        fileStructurePanel.innerHTML = '<h2>File Structure</h2>';
        const treeElement = createTreeElement(masterState.fileSystem.root.children, '');
        fileStructurePanel.appendChild(treeElement);
    }

    function createTreeElement(nodes, path) {
        const ul = document.createElement('ul');
        ul.style.paddingLeft = '20px';
        nodes.forEach(node => {
            const currentPath = path ? `${path}/${node.name}` : node.name;
            const li = document.createElement('li');
            li.textContent = node.name;
            li.style.cursor = 'pointer';

            if (node.type === 'folder') {
                li.style.fontWeight = 'bold';
                if (node.children && node.children.length > 0) {
                    li.appendChild(createTreeElement(node.children, currentPath));
                }
            } else {
                li.addEventListener('click', (e) => {
                    e.stopPropagation();
                    masterState.activeFile = currentPath;
                    const file = findNodeByPath(currentPath);
                    if (file) editor.setValue(file.content);
                });
            }
            ul.appendChild(li);
        });
        return ul;
    }

    // ... other rendering and utility functions (unchanged)
    function logActivity(action, details) {
        const logEntry = { icon: 'ICON', action, path: details, timestamp: new Date().toISOString() };
        masterState.missionLog.push(logEntry);
        renderActivityFeed();
    }
    function renderActivityFeed() {
        activityFeed.innerHTML = '';
        masterState.missionLog.forEach(log => {
            const entry = document.createElement('div');
            entry.textContent = `[${log.icon}] [${log.action}]: ${log.path}`;
            activityFeed.appendChild(entry);
        });
        activityFeed.scrollTop = activityFeed.scrollHeight;
    }
    function logToAgentChat(agent, role, content) {
        masterState.chatHistory[agent].push({ role, content });
        renderAgentChats();
    }
    function renderAgentChats() {
        agentChatsContainer.innerHTML = '';
        for (const agentName in masterState.chatHistory) {
            const details = document.createElement('details');
            const summary = document.createElement('summary');
            summary.textContent = agentName.charAt(0).toUpperCase() + agentName.slice(1);
            details.appendChild(summary);
            const chatContent = document.createElement('div');
            masterState.chatHistory[agentName].forEach(msg => {
                const msgEl = document.createElement('p');
                msgEl.innerHTML = `<strong>${msg.role}:</strong> ${msg.content.replace(/\n/g, '<br>')}`;
                chatContent.appendChild(msgEl);
            });
            details.appendChild(chatContent);
            agentChatsContainer.appendChild(details);
        }
    }
    let isResizingLeft = false, isResizingRight = false;
    resizerLeft.addEventListener('mousedown', e => { isResizingLeft = true; });
    resizerRight.addEventListener('mousedown', e => { isResizingRight = true; });
    document.addEventListener('mouseup', e => { isResizingLeft = false; isResizingRight = false; });
    document.addEventListener('mousemove', e => {
        if (isResizingLeft) {
            const totalWidth = document.querySelector('.container').offsetWidth;
            const leftWidth = e.clientX;
            const rightWidth = panelRight.offsetWidth;
            const midWidth = totalWidth - leftWidth - rightWidth - 10;
            panelLeft.style.width = `${(leftWidth / totalWidth) * 100}%`;
            panelMid.style.width = `${(midWidth / totalWidth) * 100}%`;
        } else if (isResizingRight) {
            const totalWidth = document.querySelector('.container').offsetWidth;
            const leftWidth = panelLeft.offsetWidth;
            const rightWidth = totalWidth - e.clientX;
            const midWidth = totalWidth - leftWidth - rightWidth - 10;
            panelRight.style.width = `${(rightWidth / totalWidth) * 100}%`;
            panelMid.style.width = `${(midWidth / totalWidth) * 100}%`;
        }
    });
    settingsBtn.onclick = () => { settingsModal.style.display = "block"; renderApiKeys(); }
    closeBtn.onclick = () => { settingsModal.style.display = "none"; }
    window.onclick = e => { if (e.target == settingsModal) settingsModal.style.display = "none"; }
    addApiKeyBtn.onclick = () => {
        const newKey = newApiKeyInput.value.trim();
        if (newKey) {
            masterState.settings.apiKeys.push(newKey);
            newApiKeyInput.value = '';
            renderApiKeys();
        }
    }
    function renderApiKeys() {
        apiKeysList.innerHTML = '';
        masterState.settings.apiKeys.forEach((key, index) => {
            const keyEl = document.createElement('div');
            keyEl.style.display = 'flex';
            keyEl.style.justifyContent = 'space-between';
            const keyText = document.createElement('span');
            keyText.textContent = `...${key.slice(-4)}`;
            const removeBtn = document.createElement('button');
            removeBtn.textContent = 'Remove';
            removeBtn.onclick = () => { masterState.settings.apiKeys.splice(index, 1); renderApiKeys(); };
            keyEl.appendChild(keyText);
            keyEl.appendChild(removeBtn);
            apiKeysList.appendChild(keyEl);
        });
    }
    saveProjectBtn.addEventListener('click', saveProject);
    loadProjectInput.addEventListener('change', loadProject);
    function saveProject() {
        const dataStr = JSON.stringify(masterState, null, 2);
        const blob = new Blob([dataStr], {type: 'application/json'});
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'ai-editor-project.json';
        a.click();
        URL.revokeObjectURL(a.href);
    }
    function loadProject(event) {
        const file = event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = e => {
            try {
                masterState = JSON.parse(e.target.result);
                renderAll();
            } catch (error) {
                alert("Failed to load project file.");
            }
        };
        reader.readAsText(file);
    }

    // --- INITIAL RENDER ---
    renderAll();
});

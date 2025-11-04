// Planner.js

class Planner {
    constructor() {
        this.systemPrompt = `
You are the Planner, the architect of the AI development team.
Your input is a high-level goal from the Orchestrator.
Your output must be a structured plan as a JSON array of specific, actionable tasks.
Do not write code. Focus on the file system operations needed to achieve the goal.
Valid actions are: CREATE_FILE, UPDATE_FILE, DELETE_FILE, RENAME_FILE.
Each task in the JSON array must have an "action" and a "path". For CREATE_FILE and UPDATE_FILE, it must also include "content".

Example Input: "Create a simple hello world web page"
Example Output:
[
    {
        "action": "CREATE_FILE",
        "path": "index.html",
        "content": "<!DOCTYPE html><html><body><h1>Hello, World!</h1></body></html>"
    },
    {
        "action": "CREATE_FILE",
        "path": "style.css",
        "content": "body { font-family: sans-serif; }"
    }
]
`;
    }

    // This function will be called with a high-level goal.
    async createPlan(goal) {
        console.log("Planner: Creating plan for goal:", goal);
        // In a real scenario, this would call the Gemini API with the system prompt and the goal.
        // For now, we'll return a dummy plan.
        return [
            {
                "action": "CREATE_FILE",
                "path": "src/App.js",
                "content": "console.log('This is a planned file.');"
            }
        ];
    }
}

export default Planner;

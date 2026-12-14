import { RuntimeActions as A } from '../../../contracts/runtimeActions.js';
import * as agent from '../../../application/agentStep.js';

export function createAgentHandlers(deps) {
    return {
        [A.AGENT_STEP]: async (r) => ({
            step: await agent.agentStep({ context: r.context, observation: r.observation, history: r.history, pinnedSkills: r.pinnedSkills }, deps)
        }),
        [A.RUN_PLAN]: async (r) => ({ plan: await agent.planRun({ workItem: r.workItem, cases: r.cases, notes: r.notes }, deps) }),
        [A.AGENT_CAPABILITIES]: async () => ({ capabilities: await agent.agentCapabilities(deps) })
    };
}

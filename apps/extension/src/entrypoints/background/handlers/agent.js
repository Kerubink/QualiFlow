import { RuntimeActions as A } from '../../../contracts/runtimeActions.js';
import * as agent from '../../../application/agentStep.js';

export function createAgentHandlers(deps) {
    return {
        [A.AGENT_STEP]: async (r) => ({
            step: await agent.agentStep({ context: r.context, observation: r.observation, history: r.history }, deps)
        }),
        [A.AGENT_CAPABILITIES]: async () => ({ capabilities: await agent.agentCapabilities(deps) })
    };
}

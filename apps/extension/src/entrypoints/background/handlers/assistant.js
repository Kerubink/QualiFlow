import { RuntimeActions as A } from '../../../contracts/runtimeActions.js';
import * as assistant from '../../../application/runnerAssistant.js';

export function createAssistantHandlers(deps) {
    return {
        [A.ASSISTANT_CHAT]: async (r) => ({
            reply: await assistant.assistantChat({ context: r.context, messages: r.messages }, deps)
        })
    };
}

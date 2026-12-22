import { RuntimeActions as A } from '../../../contracts/runtimeActions.js';
import {
    getHubStatus, pairWithHub, pullSettingsFromHub, pushSettingsToHub, sendCardToHub, sendFailuresToHub, unpairFromHub
} from '../../../application/hubBridge.js';

async function respond(work) {
    try {
        return { success: true, ...(await work()) };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export function createHubHandlers(deps) {
    return {
        [A.HUB_STATUS]: () => respond(async () => ({ status: await getHubStatus(deps) })),
        [A.HUB_PAIR]: (request) => respond(() => pairWithHub({ code: request.code, url: request.url }, deps)),
        [A.HUB_UNPAIR]: () => respond(async () => { await unpairFromHub(deps); return {}; }),
        [A.HUB_SEND_CARD]: (request) => respond(async () => { await sendCardToHub({ card: request.card, provider: request.provider }, deps); return {}; }),
        [A.HUB_SEND_FAILURES]: (request) => respond(async () => { await sendFailuresToHub({ workItem: request.workItem, failures: request.failures }, deps); return {}; }),
        [A.HUB_PUSH_SETTINGS]: () => respond(() => pushSettingsToHub(deps)),
        [A.HUB_PULL_SETTINGS]: () => respond(() => pullSettingsFromHub(deps))
    };
}

import { RuntimeActions as A } from '../../../contracts/runtimeActions.js';
import * as deploy from '../../../application/deployValidation.js';

export function createDeployValidationHandlers(deps) {
    return {
        [A.DEPLOY_PLAN]: async (r) => ({
            plan: await deploy.planDeploy({ environment: r.environment, cards: r.cards, notes: r.notes }, deps)
        }),
        [A.DEPLOY_REPORT]: async (r) => ({
            report: await deploy.reportDeploy({ session: r.session, qaVerdict: r.qaVerdict }, deps)
        }),
        [A.DEPLOY_ASSISTANT]: async (r) => ({
            reply: await deploy.deployAssistant({ context: r.context, messages: r.messages }, deps)
        })
    };
}

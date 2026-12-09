import { RuntimeActions as A } from '../../../contracts/runtimeActions.js';
import * as estimation from '../../../application/sprintEstimation.js';

// Estimativa de story points da sprint (somente leitura + sugestao por IA).
export function createSprintEstimationHandlers(deps) {
    return {
        [A.GET_SPRINT_ESTIMATION]: async (r) => ({
            data: await estimation.getSprintEstimation({ iterationPath: r.iterationPath }, deps)
        }),
        [A.SUGGEST_STORY_POINTS]: async (r) => ({
            estimates: await estimation.suggestStoryPoints({ cards: r.cards, reference: r.reference }, deps)
        })
    };
}

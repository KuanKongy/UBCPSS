import type { ComponentRegistry } from '../router.js'
import { reviewComponentsRegistry } from './review.js'
import { submitFlowComponents } from './submitFlow.js'
import { suggestComponents } from './suggest.js'
import { panelComponents } from './panel.js'
import { hubComponents } from './hub.js'

export const components: ComponentRegistry = {
  ...submitFlowComponents,
  ...reviewComponentsRegistry,
  ...suggestComponents,
  ...panelComponents,
  ...hubComponents,
}

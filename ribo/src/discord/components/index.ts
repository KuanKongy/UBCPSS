import type { ComponentRegistry } from '../router.js'
import { reviewComponentsRegistry } from './review.js'
import { submitFlowComponents } from './submitFlow.js'

export const components: ComponentRegistry = {
  ...submitFlowComponents,
  ...reviewComponentsRegistry,
}

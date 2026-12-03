import type { CommandModule } from '../router.js'
import help from './help.js'
import adminConfig from './admin/config.js'
import adminPanel from './admin/panel.js'
import adminRoles from './admin/roles.js'
import { adminApprove } from './admin/approve.js'
import { adminReject } from './admin/reject.js'
import { adminRequests } from './admin/requests.js'
import { adminReview } from './admin/review.js'
import { adminStats } from './admin/stats.js'
import { adminSync } from './admin/sync.js'
import { myRequests } from './myRequests.js'
import { requestBatch } from './requestBatch.js'
import { requestContact } from './requestContact.js'
import { requestContent } from './requestContent.js'
import { requestDelete } from './requestDelete.js'
import { requestDetails } from './requestDetails.js'
import { requestEvent } from './requestEvent.js'
import { requestGallery } from './requestGallery.js'
import { requestMember } from './requestMember.js'
import suggest from './suggest.js'

/** Every slash command Ribo registers (guild-scoped). */
export const commands: CommandModule[] = [
  help,
  requestContent,
  requestEvent,
  requestMember,
  requestGallery,
  requestContact,
  requestDelete,
  requestBatch,
  suggest,
  myRequests,
  requestDetails,
  adminRequests,
  adminReview,
  adminApprove,
  adminReject,
  adminStats,
  adminSync,
  adminPanel,
  adminConfig,
  adminRoles,
]

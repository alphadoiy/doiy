export type AnnotationRow = {
  id: string
  note_id: string
  status: 'attached' | 'relocated' | 'orphaned' | 'resolved'
  anchor_version: number
  anchor_payload_json: string
  confidence: number | null
  created_by: string | null
  created_at: number
  updated_at: number
  resolved_at: number | null
}

export type AnnotationCommentRow = {
  id: string
  annotation_id: string
  body: string
  author_id: string | null
  created_at: number
  updated_at: number
  deleted_at: number | null
}

export type AnnotationEventType =
  | 'created'
  | 'relocated'
  | 'orphaned'
  | 'resolved'
  | 'reopened'
  | 'comment_added'
  | 'comment_deleted'

export type AnnotationEventRow = {
  id: string
  annotation_id: string
  event_type: AnnotationEventType
  event_payload_json: string | null
  actor: string | null
  created_at: number
}

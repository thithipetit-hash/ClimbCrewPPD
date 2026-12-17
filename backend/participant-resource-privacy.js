export function realisationVisibilitySql({
  realisationAlias = "r",
  participantAlias = "p",
  isAdminParameter = "$1",
  participantIdParameter = "$2",
} = {}) {
  return `(
    ${isAdminParameter}::boolean = true
    or ${realisationAlias}.participant_id::text = ${participantIdParameter}::text
    or coalesce(${participantAlias}.profile_public, false) = true
  )`;
}

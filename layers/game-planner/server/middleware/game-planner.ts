/** Ist der Game Planner abgeschaltet (NUXT_PUBLIC_GAME_PLANNER=false), gibt es seine Seiten (Spiele, Programm) und APIs nicht. */
export default defineEventHandler((event) => {
  if (useRuntimeConfig(event).public.gamePlanner !== false) return
  const path = event.path.split('?')[0]!
  if (path === '/orga/spiele' || path.startsWith('/api/orga/spiele') || path === '/orga/programm' || path.startsWith('/api/orga/programm')) {
    throw createError({ statusCode: 404, statusMessage: 'Nicht gefunden' })
  }
})

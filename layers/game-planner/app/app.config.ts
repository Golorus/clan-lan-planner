import type { ModuleLink } from '#shared/utils/moduleLinks'

export default defineAppConfig({
  moduleLinks: {
    orga: [
      { to: '/orga/spiele', label: 'Spiele', title: 'Game Planner: Spielkanal und Spieleliste', flag: 'gamePlanner' },
      { to: '/orga/programm', label: 'Programm', title: 'Game Planner: wiederkehrende Programmpunkte der LAN (Turniere, Offline-Spiele)', flag: 'gamePlanner' },
    ] as ModuleLink[],
  },
})

// Planaria's own state: one JSON file in the app's data folder. Credentials never go here (step 2 adds the
// system keychain); product repositories stay where the user keeps them.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { LaneRecord, Product, Workspace } from '../domain/model'

export interface PlanariaState {
  version: 1
  products: Product[]
  workspaces: Workspace[]
  lanes: LaneRecord[]
}

export const EMPTY_STATE: PlanariaState = { version: 1, products: [], workspaces: [], lanes: [] }

export class StateStore {
  constructor(private readonly file: string) {}

  read(): PlanariaState {
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<PlanariaState>
      if (data.version !== 1) return structuredClone(EMPTY_STATE)
      return { version: 1, products: data.products ?? [], workspaces: data.workspaces ?? [], lanes: data.lanes ?? [] }
    } catch {
      return structuredClone(EMPTY_STATE)
    }
  }

  update(change: (state: PlanariaState) => void): PlanariaState {
    const state = this.read()
    change(state)
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, this.file) // atomic on the same volume
    return state
  }
}

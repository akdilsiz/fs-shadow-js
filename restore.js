import { ErrArguments, ErrFileNodeNotFound } from './errors.js'
import { FileNode } from './fileNode.js'
import { Remove, Rename, Create, Move } from './event.js'
import { EventTransaction } from './eventTransaction.js'
import { VirtualTree } from './watcherVirtual.js' // eslint-disable-line
import { FMap } from './fmap.js'

/**
 * Keeps the links the restore needs besides the `FMap` table: which node a
 * node was last pushed into, and the Creates that arrived before the Create
 * of their parent. Rows can be sorted by the sender's timestamp, so a child
 * can come first; it waits here and joins its parent when the parent's
 * Create arrives. Every node is linked and every waiting entry is visited
 * once, so a restore stays linear in the list length (a hop walk is bounded
 * by the tree depth).
 *
 * A waiting node is the top of a subtree that is not attached yet; it is the
 * only kind of subtree `linkWaiting` can newly attach. Everything else the
 * tree holds, a second root row included, is left exactly as the old restore
 * left it.
 */
class NodeLinks {
  // Node -> the node whose Subs it was last pushed into.
  holders = new Map()
  // ParentUUID -> Creates waiting for that parent, in arrival order.
  waiting = new Map()
  // UUID -> the Create of that UUID that is still waiting (at most one).
  pending = new Map()
  // Waiting top -> nodes a Remove or Move could not take out of its subtree.
  leftBehind = new Map()

  /**
   * Pushes `node` into the Subs of `container` and remembers where it went.
   *
   * @param {FileNode} container
   * @param {FileNode} node
   */
  link(container, node) {
    container.Subs.push(node)

    // A node pushed into itself (ParentUUID == UUID) is an old, unreachable
    // loop; recording it would only make every upward walk run to its limit.
    if (container !== node) {
      this.holders.set(node, container)
    }
  }

  /**
   * Puts a Create whose parent has no Create yet on the waiting list.
   *
   * @param {FileNode} node
   */
  wait(node) {
    if (!this.waiting.has(node.ParentUUID)) {
      this.waiting.set(node.ParentUUID, [])
    }

    this.waiting.get(node.ParentUUID).push(node)
    this.pending.set(node.UUID, node)
  }

  /**
   * Takes a UUID off the waiting list: a Remove, a Move or a newer Create of
   * the same UUID decided where the node goes, so the old waiting copy must
   * not join its parent later and show the node a second time.
   *
   * @param {string} uUID
   */
  forget(uUID) {
    this.pending.delete(uUID)
  }

  /**
   * Links the Creates that waited for `parent` to it, in arrival order. A
   * node is skipped when `forget` took it off the list or when `parent`
   * already sits below it: joining would close a loop, and a loop would make
   * every later tree walk run forever.
   *
   * @param {FileNode} parent The node whose Create just arrived.
   */
  linkWaiting(parent) {
    const nodes = this.waiting.get(parent.UUID)
    if (typeof nodes === 'undefined') return

    this.waiting.delete(parent.UUID)

    for (const node of nodes) {
      if (this.pending.get(node.UUID) !== node) continue

      this.pending.delete(node.UUID)

      // A waiting node sits in no Subs, so it can only be above `parent` as the
      // top of its chain.
      if (this.topOf(parent) === node) continue

      this.dropLeftBehind(node)
      this.link(parent, node)
    }
  }

  /**
   * Notes a node a Remove or Move left inside a waiting subtree. `RemoveByUUID`
   * only searches below the root, so it cannot take such a node out; the old
   * restore left it there, unseen. Nothing is changed now: when the subtree's
   * top is moved into the tree by a stored Move, the old restore showed the
   * node there and so does this one. Only if the top joins its parent through
   * `linkWaiting` (a newly attached subtree) is the node taken out, see
   * `dropLeftBehind`. A holder below any other top (a second root row, a
   * removed subtree) is not noted.
   *
   * @param {?FileNode} node
   */
  rememberLeftBehind(node) {
    const holder = this.holders.get(node)
    if (typeof holder === 'undefined') return

    const top = this.topOf(holder)
    if (top === null || this.pending.get(top.UUID) !== top) return

    if (!this.leftBehind.has(top)) {
      this.leftBehind.set(top, [])
    }

    this.leftBehind.get(top).push({ node, holder })
  }

  /**
   * Takes the nodes noted for `top` out of the subtree that is about to join
   * its parent, so a removed or moved node is not shown again or twice. A
   * node whose holder was moved out of the subtree in the meantime stays.
   *
   * @param {FileNode} top
   */
  dropLeftBehind(top) {
    const entries = this.leftBehind.get(top)
    if (typeof entries === 'undefined') return

    this.leftBehind.delete(top)

    for (const { node, holder } of entries) {
      if (this.topOf(holder) !== top) continue

      const at = holder.Subs.indexOf(node)
      if (at !== -1) {
        holder.Subs.splice(at, 1)
      }

      if (this.holders.get(node) === holder) {
        this.holders.delete(node)
      }
    }
  }

  /**
   * Walks up the recorded holders and returns the node at the top of the
   * chain. The walk takes at most one hop per recorded node, so a loop made
   * by a stored Move into a descendant ends it.
   *
   * @param {FileNode} node
   * @return {?FileNode} The top, or null when the chain loops.
   */
  topOf(node) {
    let top = node

    for (let hops = 0; hops <= this.holders.size; hops++) {
      const holder = this.holders.get(top)
      if (typeof holder === 'undefined') return top

      top = holder
    }

    return null
  }
}

/**
 * Rebuilds a file tree from stored msgpack event transactions, in list order.
 *
 * A transaction with an empty `ParentUUID` becomes the root. A `Rename` or
 * `Move` whose node UUID no earlier `Create` added (an orphan row, or a row
 * sorted before its `Create`) cannot be applied: without `force` it is
 * skipped and the rest of the list is applied; with `force` the restore
 * rejects. `force` keeps its existing meaning: tree changes that cannot be
 * applied (this case and failed `Remove`/`Move` removals) reject instead of
 * being skipped.
 *
 * A `Create` whose parent has no `Create` yet (rows sorted by the sender's
 * timestamp can put a child first) waits for it and joins the parent, in
 * arrival order, when the parent's `Create` arrives; a parent that never
 * arrives leaves the node out. A `Remove`, a `Move` or a newer `Create` of
 * the same UUID ends the wait, and a node never joins a parent that sits
 * below it. A `Remove` or `Move` that cannot find a node inside a subtree
 * that still waits takes the node out when that subtree joins its parent.
 * Nodes the tree shows for an in-order list keep their place, name, meta and
 * `Subs` order; only nodes that were missing are added.
 *
 * @param {Array<Uint8Array>} transactions
 * @param {boolean} force Reject instead of skipping tree changes that cannot
 *   be applied.
 * @return {Promise<{fileNode: FileNode}>}
 * @throws {Error} Rejects with `ErrArguments` when `transactions` is not an
 *   array, with the decode error for an invalid transaction and, only when
 *   `force` is set, with `ErrFileNodeNotFound` or the removal error.
 * @constructor
 */
export const CreateFileNodeWithTransactions = async (
  transactions,
  force = false
) => {
  if (!Array.isArray(transactions))
    return Promise.reject(new Error(ErrArguments))

  const table = new FMap(),
    links = new NodeLinks()

  let root = new FileNode(),
    currentNode

  for (let i = 0; i < transactions.length; i++) {
    const { eventTransaction, error } = new EventTransaction().Decode(
      transactions[i]
    )
    if (error) {
      return Promise.reject(error)
    }

    const fileNode = eventTransaction.ToFileNode(),
      patchesNode =
        eventTransaction.Type === Rename || eventTransaction.Type === Move

    // Rename and Move patch the node an earlier Create put into the table.
    // Stored rows can arrive without that Create before them (rows sorted by
    // the sender's timestamp, or an orphan row whose Create was never
    // stored); the lookup below would then run on null and drop the whole
    // restore. Only the node's own UUID is checked: an empty ParentUUID still
    // means the root and is never read as an unknown parent. The check runs
    // before the root assignment so a skipped event is skipped whole and an
    // unknown node cannot replace the root.
    if (patchesNode && !table.has(fileNode.UUID)) {
      if (force) {
        return Promise.reject(new Error(ErrFileNodeNotFound))
      }

      continue
    }

    if (fileNode.ParentUUID === '') {
      root = fileNode
    }

    switch (eventTransaction.Type) {
      case Create:
        table.append(fileNode.UUID, fileNode)
        links.forget(fileNode.UUID)

        if (table.has(fileNode.ParentUUID)) {
          links.link(table.getLast(fileNode.ParentUUID), fileNode)
        } else if (fileNode.ParentUUID !== '') {
          // The parent's Create comes later in the list; an empty
          // ParentUUID is the root, never an unknown parent.
          links.wait(fileNode)
        }

        // The Creates that arrived before this node's Create join it now.
        links.linkWaiting(fileNode)
        break
      case Rename:
        currentNode = table.getLast(fileNode.UUID)
        currentNode.Name = fileNode.Name
        currentNode.Meta = fileNode.Meta
        break
      case Move:
        currentNode = table.getLast(fileNode.UUID)

        // The move decides the node's place; it stops waiting for the old parent.
        links.forget(currentNode.UUID)
        await root
          .RemoveByUUID(currentNode.UUID, currentNode.ParentUUID)
          .catch(e => {
            if (!force) return

            return Promise.reject(e)
          })
        links.rememberLeftBehind(currentNode)

        if (table.has(fileNode.ParentUUID)) {
          currentNode.ParentUUID = fileNode.ParentUUID
          links.link(table.getLast(fileNode.ParentUUID), currentNode)
        }
        break
      case Remove:
        // A removed node must not join its parent later.
        links.forget(fileNode.UUID)
        await root.RemoveByUUID(fileNode.UUID, fileNode.ParentUUID).catch(e => {
          if (!force) return

          return Promise.reject(e)
        })
        links.rememberLeftBehind(table.getLast(fileNode.UUID))
        break
    }

    currentNode = null
  }

  table.clear()

  return { fileNode: root }
}

/**
 * Rebuilds the tree with `CreateFileNodeWithTransactions` and restores it
 * into the watcher. The watcher is left unchanged when the rebuild rejects.
 *
 * @param {Array<Uint8Array>} transactions
 * @param {VirtualTree} tw
 * @param {boolean} force Reject instead of skipping tree changes that cannot
 *   be applied.
 * @return {Promise<void>}
 * @throws {Error} Rejects with the `CreateFileNodeWithTransactions` error.
 * @constructor
 */
export const RestoreWatcherWithTransactions = async (
  transactions,
  tw,
  force = false
) => {
  const { fileNode } = await CreateFileNodeWithTransactions(transactions, force)
  tw.Restore(fileNode)
}

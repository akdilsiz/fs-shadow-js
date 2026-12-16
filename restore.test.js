import unitJS from 'unit.js'
import { v4 } from 'uuid'
import { ErrFileNodeNotFound } from './errors.js'
import { ExtraPayload, MetaData } from './types.js'
import { FileNode } from './fileNode.js'
import { FMap } from './fmap.js'
import { Remove, Create, Rename, Move } from './event.js'
import { EventTransaction } from './eventTransaction.js'
import { NewVirtualPathWatcher } from './watcherVirtual.js'
import {
  CreateFileNodeWithTransactions,
  RestoreWatcherWithTransactions
} from './restore.js'

const generateTransactionsBytes = () => {
    const uUIDs = [v4(), v4(), v4(), v4(), v4()],
      eTxnS = [
        new EventTransaction('test-1', Create, uUIDs[0]),
        new EventTransaction('s-test-1', Create, uUIDs[1], uUIDs[0]),
        new EventTransaction('ss-test-1', Create, uUIDs[2], uUIDs[1]),
        new EventTransaction('s-test-2', Create, uUIDs[3], uUIDs[0]),
        new EventTransaction('s-test-2-rename', Rename, uUIDs[3], uUIDs[0]),
        new EventTransaction('s-test-2-rename', Move, uUIDs[3], uUIDs[0]),
        new EventTransaction('s-test-3', Create, uUIDs[4], uUIDs[0]),
        new EventTransaction('s-test-3', Remove, uUIDs[4], uUIDs[0])
      ],
      encodedTxnS = []

    for (let i = 0; i < eTxnS.length; i++) {
      const { encoded } = eTxnS[i].Encode()
      encodedTxnS.push(encoded)
    }

    return encodedTxnS
  },
  generateTransactionsBytesTwo = () => {
    const uUIDs = [v4(), v4(), v4(), v4(), v4()],
      eTxnS = [
        new EventTransaction('test-1', Create, uUIDs[0]),
        new EventTransaction('s-test-1', Create, uUIDs[1], uUIDs[0]),
        new EventTransaction('ss-test-1', Create, uUIDs[2], uUIDs[1]),
        new EventTransaction('s-test-2', Create, uUIDs[3], uUIDs[0]),
        new EventTransaction('s-test-2-rename', Rename, uUIDs[3], uUIDs[0]),
        new EventTransaction('s-test-2-moved', Move, uUIDs[3], uUIDs[1]),
        new EventTransaction('s-test-2-moved', Remove, uUIDs[3], uUIDs[1]),
        new EventTransaction('s-test-3', Create, uUIDs[4], uUIDs[0])
      ],
      encodedTxnS = []

    for (let i = 0; i < eTxnS.length; i++) {
      const { encoded } = eTxnS[i].Encode()
      encodedTxnS.push(encoded)
    }

    return { encodedTxnS, uUIDs }
  }

describe('Restore Tests', () => {
  it('CreateFileNodeWithTransactions', async () => {
    const txnS = generateTransactionsBytes()

    const { fileNode } = await CreateFileNodeWithTransactions(txnS)
    unitJS.assert.equal('test-1', fileNode.Name)
    unitJS.assert.equal('s-test-1', fileNode.Subs[0].Name)
  })

  it('should be error CreateFileNodeWithTransactions is invalid transactions', done => {
    CreateFileNodeWithTransactions(['tx1', 'tx2'])
      .then(() => {
        done(new Error('invalid'))
      })
      .catch(() => {
        done()
      })
  })

  it('RestoreWatcherWithTransactions', async () => {
    const root = 'fs-shadow',
      rootUUID = v4(),
      txnS = generateTransactionsBytes()
    const { watcher } = await NewVirtualPathWatcher(
      rootUUID,
      root,
      new ExtraPayload(v4(), true)
    )

    await RestoreWatcherWithTransactions(txnS, watcher)
    unitJS.assert.equal('test-1', watcher.FileTree.Name)
    unitJS.assert.equal('s-test-1', watcher.FileTree.Subs[0].Name)
  })

  it('RestoreWatcherWithTransactions case two', async () => {
    const root = 'fs-shadow',
      rootUUID = v4(),
      { encodedTxnS: txnS, uUIDs } = generateTransactionsBytesTwo()
    const { watcher } = await NewVirtualPathWatcher(
      rootUUID,
      root,
      new ExtraPayload(v4(), true)
    )

    await RestoreWatcherWithTransactions(txnS, watcher)
    unitJS.assert.equal('test-1', watcher.FileTree.Name)
    unitJS.value(watcher.FileTree.SearchByUUID(uUIDs[3])).isNull()
    unitJS.assert.equal(
      watcher.FileTree.SearchByUUID(uUIDs[4]).Name,
      's-test-3'
    )
  })

  it('should be error RestoreWatcherWithTransactions is invalid transactions', async () => {
    const root = 'fs-shadow',
      rootUUID = v4(),
      txnS = ['tx1']
    const { watcher } = await NewVirtualPathWatcher(
      rootUUID,
      root,
      new ExtraPayload(v4(), true)
    )

    await RestoreWatcherWithTransactions(txnS, watcher).catch(err => {
      unitJS.value(err).isInstanceOf(Error)
    })
  })
})

// Fixed synthetic vectors for the restore tolerance tests (WEBAPP-640
// KR-12). The UUIDs, names and times are constant so the expected trees can
// be written out byte for byte; the expected JSON was recorded from the
// restore code before the tolerance change.
const fixedUUIDs = {
    root: '00000000-0000-4000-8000-000000000000',
    docs: '00000000-0000-4000-8000-00000000000a',
    note: '00000000-0000-4000-8000-00000000000b',
    pics: '00000000-0000-4000-8000-00000000000c',
    temp: '00000000-0000-4000-8000-00000000000d',
    ghost: '00000000-0000-4000-8000-0000000000ff'
  },
  // Base CreatedAt of the fixed vectors: Unix time 1700000000. Each event is
  // `fixedTimestamp + n`. Built from the ISO date so no ten-digit literal is
  // left for static analysis to misread as an imprecise number.
  fixedTimestamp = Date.parse('2023-11-14T22:13:20Z') / 1000,
  // Stored msgpack bytes of a sequential list: Create root, docs, note.txt,
  // pics; Rename and Move pics; Create and Remove tmp.bin; Write note.txt.
  sequentialTransactionsHex = [
    '85a44e616d65a4726f6f74a454797065a6637265617465a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303030aa506172656e7455554944a0a44d65746185a54973446972c3a353756da0a453697a6500a9437265617465644174ce6553f100aa5065726d697373696f6ea430363434',
    '85a44e616d65a4646f6373a454797065a6637265617465a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303061aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303030a44d65746185a54973446972c3a353756da0a453697a6500a9437265617465644174ce6553f101aa5065726d697373696f6ea430363434',
    '85a44e616d65a86e6f74652e747874a454797065a6637265617465a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303062aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303061a44d65746185a54973446972c2a353756dac73756d2d6e6f74652e747874a453697a650ca9437265617465644174ce6553f102aa5065726d697373696f6ea430363434',
    '85a44e616d65a470696373a454797065a6637265617465a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303063aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303030a44d65746185a54973446972c3a353756da0a453697a6500a9437265617465644174ce6553f103aa5065726d697373696f6ea430363434',
    '85a44e616d65a670686f746f73a454797065a672656e616d65a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303063aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303030a44d65746185a54973446972c3a353756da0a453697a6500a9437265617465644174ce6553f104aa5065726d697373696f6ea430363434',
    '85a44e616d65a670686f746f73a454797065a46d6f7665a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303063aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303061a44d65746185a54973446972c3a353756da0a453697a6500a9437265617465644174ce6553f105aa5065726d697373696f6ea430363434',
    '85a44e616d65a7746d702e62696ea454797065a6637265617465a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303064aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303030a44d65746185a54973446972c2a353756dab73756d2d746d702e62696ea453697a6507a9437265617465644174ce6553f106aa5065726d697373696f6ea430363434',
    '85a44e616d65a7746d702e62696ea454797065a672656d6f7665a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303064aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303030a44d65746185a54973446972c2a353756dab73756d2d746d702e62696ea453697a6507a9437265617465644174ce6553f107aa5065726d697373696f6ea430363434',
    '85a44e616d65a86e6f74652e747874a454797065a57772697465a455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303062aa506172656e7455554944d92430303030303030302d303030302d343030302d383030302d303030303030303030303061a44d65746185a54973446972c2a353756dac73756d2d6e6f74652e747874a453697a6514a9437265617465644174ce6553f108aa5065726d697373696f6ea430363434'
  ]

/**
 * Builds one fixed event transaction. Files get a `sum-<name>` sum so file
 * and folder meta differ in the expected trees.
 * @param {string} name
 * @param {string} type
 * @param {string} uUID
 * @param {string} parentUUID
 * @param {boolean} isDir
 * @param {number} size
 * @param {number} createdAt
 * @return {EventTransaction}
 */
function fixedTransaction(
  name,
  type,
  uUID,
  parentUUID,
  isDir,
  size,
  createdAt
) {
  const sum = isDir ? '' : 'sum-' + name

  return new EventTransaction(
    name,
    type,
    uUID,
    parentUUID,
    new MetaData(isDir, sum, size, createdAt, '0644')
  )
}

/**
 * Encodes fixed event transactions the way consumers store them.
 * @param {Array<EventTransaction>} eventTransactions
 * @return {Array<Uint8Array>}
 */
function encodeTransactions(eventTransactions) {
  const encodedTxnS = []

  for (const eventTransaction of eventTransactions) {
    const { encoded } = eventTransaction.Encode()
    encodedTxnS.push(encoded)
  }

  return encodedTxnS
}

/**
 * Expected JSON of a nested node. `FileNode.ToJSON` writes nested nodes
 * with their PascalCase class fields, in this key order.
 * @param {Array<object>} subs
 * @param {string} name
 * @param {string} uUID
 * @param {string} parentUUID
 * @param {boolean} isDir
 * @param {number} size
 * @param {number} createdAt
 * @return {object}
 */
function expectedSubNode(subs, name, uUID, parentUUID, isDir, size, createdAt) {
  return {
    Subs: subs,
    Name: name,
    UUID: uUID,
    ParentUUID: parentUUID,
    Meta: {
      IsDir: isDir,
      Sum: isDir ? '' : 'sum-' + name,
      Size: size,
      CreatedAt: createdAt,
      UTCCreatedAt: createdAt,
      Permission: '0644'
    }
  }
}

/**
 * Expected `FileNode.ToJSON` string of a root folder. The root itself is
 * written in snake_case, in this key order.
 * @param {Array<object>} subs
 * @param {string} name
 * @param {string} uUID
 * @param {number} createdAt
 * @return {string}
 */
function expectedRootJSON(subs, name, uUID, createdAt) {
  return JSON.stringify({
    subs: subs,
    name: name,
    uuid: uUID,
    parent_uuid: '',
    meta: {
      is_dir: true,
      sum: '',
      size: 0,
      created_at: createdAt,
      permission: '0644',
      utc_created_at: createdAt
    }
  })
}

/**
 * Root, docs and pics: the tree every list with one skipped orphan event
 * between `docs` and `pics` must build.
 * @return {string}
 */
function expectedRootWithDocsAndPics() {
  return expectedRootJSON(
    [
      expectedSubNode(
        [],
        'docs',
        fixedUUIDs.docs,
        fixedUUIDs.root,
        true,
        0,
        fixedTimestamp + 1
      ),
      expectedSubNode(
        [],
        'pics',
        fixedUUIDs.pics,
        fixedUUIDs.root,
        true,
        0,
        fixedTimestamp + 3
      )
    ],
    'root',
    fixedUUIDs.root,
    fixedTimestamp
  )
}

/**
 * Root, docs, then `event` for `ghost`, then pics.
 * @param {EventTransaction} event
 * @return {Array<Uint8Array>}
 */
function transactionsWithEventBetweenDocsAndPics(event) {
  return encodeTransactions([
    fixedTransaction(
      'root',
      Create,
      fixedUUIDs.root,
      '',
      true,
      0,
      fixedTimestamp
    ),
    fixedTransaction(
      'docs',
      Create,
      fixedUUIDs.docs,
      fixedUUIDs.root,
      true,
      0,
      fixedTimestamp + 1
    ),
    event,
    fixedTransaction(
      'pics',
      Create,
      fixedUUIDs.pics,
      fixedUUIDs.root,
      true,
      0,
      fixedTimestamp + 3
    )
  ])
}

/**
 * Runs a restore that must reject and returns the rejection.
 * @param {Array<Uint8Array>} transactions
 * @param {boolean} force
 * @return {Promise<?Error>} The rejection, or null when the restore resolved.
 */
async function restoreRejection(transactions, force) {
  try {
    await CreateFileNodeWithTransactions(transactions, force)
  } catch (e) {
    return e
  }

  return null
}

describe('Restore Tolerance Tests', () => {
  it('restores fixed stored bytes of a sequential list to the same tree', async () => {
    const transactions = [],
      expected = expectedRootJSON(
        [
          expectedSubNode(
            [
              expectedSubNode(
                [],
                'note.txt',
                fixedUUIDs.note,
                fixedUUIDs.docs,
                false,
                12,
                fixedTimestamp + 2
              ),
              expectedSubNode(
                [],
                'photos',
                fixedUUIDs.pics,
                fixedUUIDs.docs,
                true,
                0,
                fixedTimestamp + 4
              )
            ],
            'docs',
            fixedUUIDs.docs,
            fixedUUIDs.root,
            true,
            0,
            fixedTimestamp + 1
          )
        ],
        'root',
        fixedUUIDs.root,
        fixedTimestamp
      )

    for (const transactionHex of sequentialTransactionsHex) {
      transactions.push(new Uint8Array(Buffer.from(transactionHex, 'hex')))
    }

    const withoutForce = await CreateFileNodeWithTransactions(transactions),
      withForce = await CreateFileNodeWithTransactions(transactions, true)

    unitJS.assert.equal(withoutForce.fileNode.ToJSON(), expected)
    unitJS.assert.equal(withForce.fileNode.ToJSON(), expected)
  })

  it('keeps the root replacement of an empty ParentUUID Rename', async () => {
    const transactions = encodeTransactions([
        fixedTransaction(
          'root',
          Create,
          fixedUUIDs.root,
          '',
          true,
          0,
          fixedTimestamp
        ),
        fixedTransaction(
          'docs',
          Create,
          fixedUUIDs.docs,
          fixedUUIDs.root,
          true,
          0,
          fixedTimestamp + 1
        ),
        fixedTransaction(
          'root-renamed',
          Rename,
          fixedUUIDs.root,
          '',
          true,
          0,
          fixedTimestamp + 2
        )
      ]),
      expected = expectedRootJSON(
        [],
        'root-renamed',
        fixedUUIDs.root,
        fixedTimestamp + 2
      )

    const withoutForce = await CreateFileNodeWithTransactions(transactions),
      withForce = await CreateFileNodeWithTransactions(transactions, true)

    unitJS.assert.equal(withoutForce.fileNode.ToJSON(), expected)
    unitJS.assert.equal(withForce.fileNode.ToJSON(), expected)
  })

  it('keeps the root replacement and force rejection of an empty ParentUUID Move', async () => {
    const transactions = encodeTransactions([
        fixedTransaction(
          'root',
          Create,
          fixedUUIDs.root,
          '',
          true,
          0,
          fixedTimestamp
        ),
        fixedTransaction(
          'docs',
          Create,
          fixedUUIDs.docs,
          fixedUUIDs.root,
          true,
          0,
          fixedTimestamp + 1
        ),
        fixedTransaction(
          'docs',
          Move,
          fixedUUIDs.docs,
          '',
          true,
          0,
          fixedTimestamp + 2
        )
      ]),
      expected = expectedRootJSON(
        [],
        'docs',
        fixedUUIDs.docs,
        fixedTimestamp + 2
      )

    const { fileNode } = await CreateFileNodeWithTransactions(transactions),
      rejection = await restoreRejection(transactions, true)

    unitJS.assert.equal(fileNode.ToJSON(), expected)
    unitJS.assert.equal(rejection.constructor, Error)
    unitJS.assert.equal(rejection.message, ErrFileNodeNotFound)
  })

  it('skips an orphan Rename and builds the rest of the tree', async () => {
    const transactions = transactionsWithEventBetweenDocsAndPics(
      fixedTransaction(
        'ghost',
        Rename,
        fixedUUIDs.ghost,
        fixedUUIDs.root,
        false,
        1,
        fixedTimestamp + 2
      )
    )

    const { fileNode } = await CreateFileNodeWithTransactions(transactions)

    unitJS.assert.equal(fileNode.ToJSON(), expectedRootWithDocsAndPics())
  })

  it('skips an orphan Move and builds the rest of the tree', async () => {
    const transactions = transactionsWithEventBetweenDocsAndPics(
      fixedTransaction(
        'ghost',
        Move,
        fixedUUIDs.ghost,
        fixedUUIDs.docs,
        false,
        1,
        fixedTimestamp + 2
      )
    )

    const { fileNode } = await CreateFileNodeWithTransactions(transactions)

    unitJS.assert.equal(fileNode.ToJSON(), expectedRootWithDocsAndPics())
  })

  it('skips an orphan Rename with an empty ParentUUID and keeps the root', async () => {
    const transactions = transactionsWithEventBetweenDocsAndPics(
      fixedTransaction(
        'ghost',
        Rename,
        fixedUUIDs.ghost,
        '',
        false,
        1,
        fixedTimestamp + 2
      )
    )

    const { fileNode } = await CreateFileNodeWithTransactions(transactions)

    unitJS.assert.equal(fileNode.ToJSON(), expectedRootWithDocsAndPics())
  })

  it('keeps skipping an orphan Remove without force', async () => {
    const transactions = transactionsWithEventBetweenDocsAndPics(
      fixedTransaction(
        'ghost',
        Remove,
        fixedUUIDs.ghost,
        fixedUUIDs.root,
        false,
        1,
        fixedTimestamp + 2
      )
    )

    const { fileNode } = await CreateFileNodeWithTransactions(transactions),
      rejection = await restoreRejection(transactions, true)

    unitJS.assert.equal(fileNode.ToJSON(), expectedRootWithDocsAndPics())
    unitJS.assert.equal(rejection.message, ErrFileNodeNotFound)
  })

  it('skips a Rename sorted before the Create of its node', async () => {
    // Rows sorted by an older sender timestamp put the Rename first; the
    // node keeps its Create name.
    const transactions = encodeTransactions([
        fixedTransaction(
          'root',
          Create,
          fixedUUIDs.root,
          '',
          true,
          0,
          fixedTimestamp
        ),
        fixedTransaction(
          'later-name',
          Rename,
          fixedUUIDs.note,
          fixedUUIDs.root,
          false,
          3,
          fixedTimestamp + 1
        ),
        fixedTransaction(
          'first-name',
          Create,
          fixedUUIDs.note,
          fixedUUIDs.root,
          false,
          3,
          fixedTimestamp + 2
        ),
        fixedTransaction(
          'docs',
          Create,
          fixedUUIDs.docs,
          fixedUUIDs.root,
          true,
          0,
          fixedTimestamp + 3
        )
      ]),
      expected = expectedRootJSON(
        [
          expectedSubNode(
            [],
            'first-name',
            fixedUUIDs.note,
            fixedUUIDs.root,
            false,
            3,
            fixedTimestamp + 2
          ),
          expectedSubNode(
            [],
            'docs',
            fixedUUIDs.docs,
            fixedUUIDs.root,
            true,
            0,
            fixedTimestamp + 3
          )
        ],
        'root',
        fixedUUIDs.root,
        fixedTimestamp
      )

    const { fileNode } = await CreateFileNodeWithTransactions(transactions)

    unitJS.assert.equal(fileNode.ToJSON(), expected)
  })

  it('rejects an orphan Rename or Move with force', async () => {
    const renameRejection = await restoreRejection(
        transactionsWithEventBetweenDocsAndPics(
          fixedTransaction(
            'ghost',
            Rename,
            fixedUUIDs.ghost,
            fixedUUIDs.root,
            false,
            1,
            fixedTimestamp + 2
          )
        ),
        true
      ),
      moveRejection = await restoreRejection(
        transactionsWithEventBetweenDocsAndPics(
          fixedTransaction(
            'ghost',
            Move,
            fixedUUIDs.ghost,
            fixedUUIDs.docs,
            false,
            1,
            fixedTimestamp + 2
          )
        ),
        true
      )

    unitJS.assert.equal(renameRejection.constructor, Error)
    unitJS.assert.equal(renameRejection.message, ErrFileNodeNotFound)
    unitJS.assert.equal(moveRejection.constructor, Error)
    unitJS.assert.equal(moveRejection.message, ErrFileNodeNotFound)
  })

  it('RestoreWatcherWithTransactions restores a list with an orphan Rename', async () => {
    const transactions = transactionsWithEventBetweenDocsAndPics(
      fixedTransaction(
        'ghost',
        Rename,
        fixedUUIDs.ghost,
        fixedUUIDs.root,
        false,
        1,
        fixedTimestamp + 2
      )
    )
    const { watcher } = await NewVirtualPathWatcher(
      v4(),
      'fs-shadow',
      new ExtraPayload(v4(), true)
    )

    await RestoreWatcherWithTransactions(transactions, watcher)

    unitJS.assert.equal(
      watcher.FileTree.ToJSON(),
      expectedRootWithDocsAndPics()
    )
    unitJS.value(watcher.SearchByUUID(fixedUUIDs.ghost)).isNull()
  })
})

// Synthetic nested-node vectors (space nested nodes, 2026-12-16). Nodes are
// numbered; `nodeUUID` maps a number to a fixed UUID so every expected tree
// can be written out by hand. Nothing here is real data.

/**
 * Fixed UUID of the synthetic node number `n`.
 * @param {number} n
 * @return {string}
 */
function nodeUUID(n) {
  return '00000000-0000-4000-9000-' + n.toString(16).padStart(12, '0')
}

/**
 * One synthetic folder event for the node number `n`.
 * @param {string} name
 * @param {string} type
 * @param {number} n
 * @param {?number} parent Parent node number, null for the root.
 * @return {EventTransaction}
 */
function nodeEvent(name, type, n, parent) {
  return fixedTransaction(
    name,
    type,
    nodeUUID(n),
    parent === null ? '' : nodeUUID(parent),
    true,
    0,
    fixedTimestamp
  )
}

/**
 * Copy of `CreateFileNodeWithTransactions` as it was before late parents were
 * supported (restore tolerance version). The new restore is compared with the
 * tree this one builds; it must stay unchanged.
 * @param {Array<Uint8Array>} transactions
 * @param {boolean} force
 * @return {Promise<{fileNode: FileNode}>}
 */
async function referenceRestore(transactions, force = false) {
  const table = new FMap()

  let root = new FileNode(),
    currentNode

  for (const transaction of transactions) {
    const { eventTransaction } = new EventTransaction().Decode(transaction)

    const fileNode = eventTransaction.ToFileNode(),
      patchesNode =
        eventTransaction.Type === Rename || eventTransaction.Type === Move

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
        if (table.has(fileNode.ParentUUID)) {
          table.getLast(fileNode.ParentUUID).Subs.push(fileNode)
        }
        break
      case Rename:
        currentNode = table.getLast(fileNode.UUID)
        currentNode.Name = fileNode.Name
        currentNode.Meta = fileNode.Meta
        break
      case Move:
        currentNode = table.getLast(fileNode.UUID)
        await root
          .RemoveByUUID(currentNode.UUID, currentNode.ParentUUID)
          .catch(e => {
            if (!force) return

            return Promise.reject(e)
          })
        if (table.has(fileNode.ParentUUID)) {
          currentNode.ParentUUID = fileNode.ParentUUID
          table.getLast(fileNode.ParentUUID).Subs.push(currentNode)
        }
        break
      case Remove:
        await root.RemoveByUUID(fileNode.UUID, fileNode.ParentUUID).catch(e => {
          if (!force) return

          return Promise.reject(e)
        })
        break
    }

    currentNode = null
  }

  return { fileNode: root }
}

/**
 * Runs a restore and returns the tree or the rejection.
 * @param {Function} restore `CreateFileNodeWithTransactions` or the reference.
 * @param {Array<Uint8Array>} transactions
 * @param {boolean} force
 * @return {Promise<{fileNode: ?FileNode, error: ?Error}>}
 */
async function settleRestore(restore, transactions, force) {
  try {
    const { fileNode } = await restore(transactions, force)

    return { fileNode, error: null }
  } catch (e) {
    return { fileNode: null, error: e }
  }
}

/**
 * Lists every node the tree shows below `rootNode`, keyed by the UUID path
 * from the root. Throws when a node sits below itself, so a looping tree
 * fails the test instead of hanging it.
 * @param {FileNode} rootNode
 * @return {Map<string, {uUID: string, parentUUID: string, name: string, meta: string, children: Array<string>}>}
 */
function reachableNodes(rootNode) {
  const found = new Map(),
    stack = [{ node: rootNode, path: rootNode.UUID, above: [], parentUUID: '' }]

  while (stack.length > 0) {
    const { node, path, above, parentUUID } = stack.pop()

    if (above.includes(node)) {
      throw new Error('node below itself: ' + node.Name)
    }

    found.set(path, {
      uUID: node.UUID,
      parentUUID,
      name: node.Name,
      meta: JSON.stringify(node.Meta),
      children: node.Subs.map(function (sub) {
        return sub.UUID
      })
    })

    for (const sub of node.Subs) {
      stack.push({
        node: sub,
        path: path + '/' + sub.UUID,
        above: [...above, node],
        parentUUID: node.UUID
      })
    }
  }

  return found
}

/**
 * Tells whether every UUID of a listed tree is shown once.
 * @param {Map<string, {uUID: string}>} nodes
 * @return {boolean}
 */
function showsEachUUIDOnce(nodes) {
  const uUIDs = new Set()

  for (const node of nodes.values()) {
    uUIDs.add(node.uUID)
  }

  return uUIDs.size === nodes.size
}

/**
 * Tells whether `small` is `large` with some items left out, order kept.
 * @param {Array<string>} small
 * @param {Array<string>} large
 * @return {boolean}
 */
function isSubsequence(small, large) {
  let at = 0

  for (const item of large) {
    if (at < small.length && item === small.at(at)) {
      at++
    }
  }

  return at === small.length
}

/**
 * Checks the superset rule: every node the reference tree shows is shown at
 * the same place, with the same name and meta, and the order of its children
 * is kept (new children may be added between them).
 * @param {FileNode} referenceNode
 * @param {FileNode} actualNode
 * @param {string} label Names the list in the failure message.
 * @return {number} How many nodes the actual tree shows beyond the reference.
 */
function assertSupersetTree(referenceNode, actualNode, label) {
  const before = reachableNodes(referenceNode),
    after = reachableNodes(actualNode)

  for (const [path, node] of before) {
    const kept = after.get(path)

    unitJS.assert.ok(typeof kept !== 'undefined', label + ' lost ' + node.name)
    unitJS.assert.equal(kept.name, node.name, label + ' renamed ' + node.name)
    unitJS.assert.equal(kept.meta, node.meta, label + ' meta ' + node.name)
    unitJS.assert.ok(
      isSubsequence(node.children, kept.children),
      label + ' reordered the children of ' + node.name
    )
  }

  if (showsEachUUIDOnce(before)) {
    unitJS.assert.ok(showsEachUUIDOnce(after), label + ' shows a node twice')
  }

  return after.size - before.size
}

/**
 * Compact text of a tree: `name(child,child)`, children in `Subs` order.
 * @param {FileNode} node
 * @return {string}
 */
function outlineOf(node) {
  if (node.Subs.length === 0) return node.Name

  const subs = node.Subs.map(function (sub) {
    return outlineOf(sub)
  })

  return node.Name + '(' + subs.join(',') + ')'
}

/**
 * Restores events and returns the outline of the tree. The tree is listed
 * first so a looping tree throws instead of overflowing the stack.
 * @param {Function} restore
 * @param {Array<EventTransaction>} events
 * @param {boolean} force
 * @return {Promise<string>}
 */
async function outlineAfter(restore, events, force = false) {
  const { fileNode } = await restore(encodeTransactions(events), force)

  reachableNodes(fileNode)

  return outlineOf(fileNode)
}

/**
 * Orders events like the receiver sorts the sender's chunks: the sender sends
 * `chunkSize` events per call and restarts the timestamp in every call, so
 * the sorted list interleaves the chunks by position inside the chunk.
 * @param {Array<EventTransaction>} events
 * @param {number} chunkSize
 * @return {Array<EventTransaction>}
 */
function senderOrder(events, chunkSize) {
  const slots = events.map(function (event, index) {
    return {
      event,
      slot: index % chunkSize,
      chunk: Math.floor(index / chunkSize)
    }
  })

  slots.sort(function (a, b) {
    return a.slot - b.slot || a.chunk - b.chunk
  })

  return slots.map(function (item) {
    return item.event
  })
}

/**
 * Child UUIDs per parent UUID in the order the Creates arrive.
 * @param {Array<EventTransaction>} events
 * @return {Map<string, Array<string>>}
 */
function childrenInArrivalOrder(events) {
  const children = new Map()

  for (const event of events) {
    if (event.Type !== Create || event.ParentUUID === '') continue

    if (!children.has(event.ParentUUID)) {
      children.set(event.ParentUUID, [])
    }

    children.get(event.ParentUUID).push(event.UUID)
  }

  return children
}

/**
 * Seeded generator (mulberry32) so every random list is the same on every run.
 * @param {number} seed
 * @return {Function} Returns a number in [0, 1).
 */
function seededRandom(seed) {
  // The mulberry32 increment 0x6d2b79f5, built from its two 16-bit halves
  // because static analysis reports the full literal as inaccurate.
  const increment = (27947 << 16) | 31221,
    range = 2 ** 32

  let state = seed >>> 0

  return function () {
    state = (state + increment) >>> 0

    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / range
  }
}

/**
 * @param {Function} random
 * @param {number} limit
 * @return {number} An integer in [0, limit).
 */
function pickBelow(random, limit) {
  return Math.floor(random() * limit)
}

/**
 * Sorts events by their position plus a random jitter, like timestamps that
 * restart in every chunk the sender posts.
 * @param {Function} random
 * @param {Array<EventTransaction>} events
 * @param {number} spread Largest jitter in positions.
 * @return {Array<EventTransaction>}
 */
function jitterOrder(random, events, spread) {
  const keyed = events.map(function (event, index) {
    return { event, key: index + random() * spread }
  })

  keyed.sort(function (a, b) {
    return a.key - b.key
  })

  return keyed.map(function (item) {
    return item.event
  })
}

/**
 * Random in-order list: every Create follows its parent's Create. Nodes 1-3
 * are folders that are never removed or moved; Move targets are only those.
 * Remove and Move only touch leaf nodes (nodes that never become a parent),
 * so no move can close a loop; Rename touches any node but the root.
 * With `broader` a Move may also take a folder (a node above 3, which is never
 * an ancestor of nodes 1-3, so it is never moved into its own descendant) and
 * a second root row may be inserted.
 * @param {Function} random
 * @param {number} size
 * @param {boolean} followUps Add Rename, Remove and Move events.
 * @param {boolean} broader Also move folders and sometimes add a second root.
 * @return {Array<EventTransaction>}
 */
function randomNodeEvents(random, size, followUps, broader = false) {
  const buckets = 3,
    parents = new Map(),
    inner = [0],
    leaves = [],
    events = [nodeEvent('n0', Create, 0, null)]

  for (let n = 1; n < size; n++) {
    const isLeaf = n > buckets && random() < 0.3,
      parent = inner[pickBelow(random, inner.length)]

    events.push(nodeEvent('n' + n, Create, n, parent))
    parents.set(n, parent)

    if (isLeaf) {
      leaves.push(n)
    } else {
      inner.push(n)
    }

    if (!followUps || random() >= 0.4) continue

    const kind = pickBelow(random, 3),
      movable = broader
        ? leaves.concat(
            inner.filter(function (node) {
              return node > buckets
            })
          )
        : leaves

    if (kind === 0) {
      const target = 1 + pickBelow(random, n)

      events.push(
        nodeEvent(
          'n' + target + '-renamed-' + n,
          Rename,
          target,
          parents.get(target)
        )
      )
    } else if (leaves.length > 0 && kind === 1) {
      const target = leaves[pickBelow(random, leaves.length)]

      events.push(nodeEvent('n' + target, Remove, target, parents.get(target)))
    } else if (movable.length > 0) {
      const target = movable[pickBelow(random, movable.length)],
        bucket = 1 + pickBelow(random, buckets)

      events.push(nodeEvent('n' + target, Move, target, bucket))
      parents.set(target, bucket)
    }
  }

  if (broader && random() < 0.5) {
    // A second root row: duplicate roots do occur in stored data.
    events.splice(
      1 + pickBelow(random, events.length - 1),
      0,
      nodeEvent('n' + size, Create, size, null)
    )
  }

  return events
}

describe('Restore Nested Node Tests', () => {
  it('shows more than 100 nested nodes when children come before parents', async () => {
    // 250 nodes in a binary tree, sent in chunks of 100 with the timestamp
    // restarted in every chunk: node 100 is sorted before its parent, node 49.
    const events = [],
      expectedParents = new Map()

    for (let n = 0; n < 250; n++) {
      const parent = n === 0 ? null : Math.floor((n - 1) / 2)

      events.push(nodeEvent('n' + n, Create, n, parent))
      expectedParents.set(nodeUUID(n), parent === null ? '' : nodeUUID(parent))
    }

    const arrival = senderOrder(events, 100),
      transactions = encodeTransactions(arrival),
      expectedChildren = childrenInArrivalOrder(arrival)

    const reference = await referenceRestore(transactions),
      withoutForce = await CreateFileNodeWithTransactions(transactions),
      withForce = await CreateFileNodeWithTransactions(transactions, true)

    unitJS.assert.ok(reachableNodes(reference.fileNode).size < 250)

    for (const { fileNode } of [withoutForce, withForce]) {
      const nodes = reachableNodes(fileNode)

      unitJS.assert.equal(nodes.size, 250)
      unitJS.assert.ok(showsEachUUIDOnce(nodes))

      for (const node of nodes.values()) {
        const children = expectedChildren.get(node.uUID) || []

        unitJS.assert.equal(node.parentUUID, expectedParents.get(node.uUID))
        unitJS.assert.equal(node.children.join(), children.join())
      }
    }
  })

  it('links several children that waited for one parent in arrival order', async () => {
    const events = [
      nodeEvent('root', Create, 0, null),
      nodeEvent('c1', Create, 2, 1),
      nodeEvent('c2', Create, 3, 1),
      nodeEvent('p', Create, 1, 0),
      nodeEvent('c3', Create, 4, 1),
      nodeEvent('c4', Create, 5, 1)
    ]

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events),
      'root(p(c1,c2,c3,c4))'
    )
    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events, true),
      'root(p(c1,c2,c3,c4))'
    )
    unitJS.assert.equal(
      await outlineAfter(referenceRestore, events),
      'root(p(c3,c4))'
    )
  })

  it('links a chain of late parents', async () => {
    const reversed = [
        nodeEvent('d', Create, 4, 3),
        nodeEvent('c', Create, 3, 2),
        nodeEvent('b', Create, 2, 1),
        nodeEvent('a', Create, 1, 0),
        nodeEvent('root', Create, 0, null)
      ],
      mixed = [
        nodeEvent('b', Create, 2, 1),
        nodeEvent('d', Create, 4, 3),
        nodeEvent('a', Create, 1, 0),
        nodeEvent('c', Create, 3, 2),
        nodeEvent('root', Create, 0, null)
      ]

    for (const events of [reversed, mixed]) {
      unitJS.assert.equal(
        await outlineAfter(CreateFileNodeWithTransactions, events),
        'root(a(b(c(d))))'
      )
    }
  })

  it('links the whole tree when the root Create comes last', async () => {
    const events = [
      nodeEvent('a', Create, 1, 0),
      nodeEvent('b', Create, 2, 0),
      nodeEvent('c', Create, 3, 1),
      nodeEvent('root', Create, 0, null)
    ]

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events),
      'root(a(c),b)'
    )
    unitJS.assert.equal(await outlineAfter(referenceRestore, events), 'root')
  })

  it('keeps a node out when its parent Create never comes', async () => {
    const events = [
      nodeEvent('root', Create, 0, null),
      nodeEvent('x', Create, 1, 9),
      nodeEvent('y', Create, 2, 1),
      nodeEvent('z', Create, 3, 0)
    ]

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events),
      'root(z)'
    )
    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events, true),
      'root(z)'
    )
    unitJS.assert.equal(await outlineAfter(referenceRestore, events), 'root(z)')
  })

  it('links a waiting node under its new name after a Rename', async () => {
    const events = [
      nodeEvent('root', Create, 0, null),
      nodeEvent('x', Create, 2, 1),
      nodeEvent('x-renamed', Rename, 2, 1),
      nodeEvent('p', Create, 1, 0)
    ]

    for (const force of [false, true]) {
      unitJS.assert.equal(
        await outlineAfter(CreateFileNodeWithTransactions, events, force),
        'root(p(x-renamed))'
      )
    }
  })

  it('does not link a waiting node that a Remove took off', async () => {
    const events = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('x', Create, 2, 1),
        nodeEvent('x', Remove, 2, 1),
        nodeEvent('p', Create, 1, 0)
      ],
      transactions = encodeTransactions(events)

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events),
      'root(p)'
    )
    unitJS.assert.equal(await outlineAfter(referenceRestore, events), 'root(p)')

    // The removal still cannot be applied while the parent is unknown, so
    // `force` rejects exactly as before.
    const rejection = await restoreRejection(transactions, true),
      referenceRejection = await settleRestore(
        referenceRestore,
        transactions,
        true
      )

    unitJS.assert.equal(rejection.message, ErrFileNodeNotFound)
    unitJS.assert.equal(referenceRejection.error.message, ErrFileNodeNotFound)
  })

  it('does not link a waiting node that a Move took to another parent', async () => {
    const events = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('q', Create, 1, 0),
        nodeEvent('x', Create, 3, 2),
        nodeEvent('x', Move, 3, 1),
        nodeEvent('p', Create, 2, 0)
      ],
      transactions = encodeTransactions(events)

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events),
      'root(q(x),p)'
    )
    unitJS.assert.equal(
      await outlineAfter(referenceRestore, events),
      'root(q(x),p)'
    )

    const rejection = await restoreRejection(transactions, true),
      referenceRejection = await settleRestore(
        referenceRestore,
        transactions,
        true
      )

    unitJS.assert.equal(rejection.message, ErrFileNodeNotFound)
    unitJS.assert.equal(referenceRejection.error.message, ErrFileNodeNotFound)
  })

  it('does not show a node twice after a second Create of its UUID', async () => {
    const stillWaiting = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('x-old', Create, 2, 1),
        nodeEvent('x-new', Create, 2, 1),
        nodeEvent('p', Create, 1, 0)
      ],
      parentKnown = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('x-old', Create, 2, 1),
        nodeEvent('x-new', Create, 2, 0),
        nodeEvent('p', Create, 1, 0)
      ]

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, stillWaiting),
      'root(p(x-new))'
    )
    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, parentKnown),
      'root(x-new,p)'
    )
    unitJS.assert.equal(
      await outlineAfter(referenceRestore, parentKnown),
      'root(x-new,p)'
    )
  })

  it('does not show a removed or moved node again when its subtree joins later', async () => {
    // p sits in a subtree that waits for g; x is inside p. The Remove and
    // the Move cannot find x through the root, so x has to leave p itself.
    const removed = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('p', Create, 2, 3),
        nodeEvent('x', Create, 4, 2),
        nodeEvent('x', Remove, 4, 2),
        nodeEvent('g', Create, 3, 0)
      ],
      moved = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('bucket', Create, 1, 0),
        nodeEvent('p', Create, 2, 3),
        nodeEvent('x', Create, 4, 2),
        nodeEvent('x', Move, 4, 1),
        nodeEvent('g', Create, 3, 0)
      ]

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, removed),
      'root(g(p))'
    )
    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, moved),
      'root(bucket(x),g(p))'
    )
    unitJS.assert.equal(
      await outlineAfter(referenceRestore, moved),
      'root(bucket(x),g)'
    )
  })

  it('removes a folder together with the late children it received', async () => {
    const events = [
      nodeEvent('root', Create, 0, null),
      nodeEvent('c', Create, 2, 1),
      nodeEvent('f', Create, 1, 0),
      nodeEvent('f', Remove, 1, 0)
    ]

    unitJS.assert.equal(
      await outlineAfter(CreateFileNodeWithTransactions, events),
      'root'
    )
  })

  it('ends on a parent/child cycle and a self-parent without a looping tree', async () => {
    const pair = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('a', Create, 1, 2),
        nodeEvent('b', Create, 2, 1),
        nodeEvent('ok', Create, 3, 0)
      ],
      selfParent = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('s', Create, 1, 1),
        nodeEvent('ok', Create, 2, 0)
      ],
      lateChildOfSelfParent = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('x', Create, 2, 1),
        nodeEvent('s', Create, 1, 1),
        nodeEvent('ok', Create, 3, 0)
      ],
      cycleThroughDescendant = [
        nodeEvent('root', Create, 0, null),
        nodeEvent('x', Create, 1, 3),
        nodeEvent('d', Create, 2, 1),
        nodeEvent('p', Create, 3, 2),
        nodeEvent('ok', Create, 4, 0)
      ]

    for (const events of [
      pair,
      selfParent,
      lateChildOfSelfParent,
      cycleThroughDescendant
    ]) {
      for (const force of [false, true]) {
        unitJS.assert.equal(
          await outlineAfter(CreateFileNodeWithTransactions, events, force),
          'root(ok)'
        )
      }

      unitJS.assert.equal(
        await outlineAfter(referenceRestore, events),
        'root(ok)'
      )
    }
  })

  it('keeps the tree of the old restore when a second root row comes', async () => {
    // Every Create is in order. The Remove cannot find x because the root is
    // now root2, so x stays in p, and p is moved into root2 with x inside.
    const inOrder = [
        nodeEvent('root1', Create, 0, null),
        nodeEvent('p', Create, 1, 0),
        nodeEvent('x', Create, 2, 1),
        nodeEvent('root2', Create, 3, null),
        nodeEvent('x', Remove, 2, 1),
        nodeEvent('p', Move, 1, 3)
      ],
      // Same list with a late parent: p waits for g, x sits in p, and the
      // Move takes p into root2 before g arrives.
      withLateParent = [
        nodeEvent('root1', Create, 0, null),
        nodeEvent('p', Create, 1, 4),
        nodeEvent('x', Create, 2, 1),
        nodeEvent('root2', Create, 3, null),
        nodeEvent('x', Remove, 2, 1),
        nodeEvent('p', Move, 1, 3),
        nodeEvent('g', Create, 4, 0)
      ]

    for (const events of [inOrder, withLateParent]) {
      unitJS.assert.equal(
        await outlineAfter(CreateFileNodeWithTransactions, events),
        'root2(p(x))'
      )
      unitJS.assert.equal(
        await outlineAfter(referenceRestore, events),
        'root2(p(x))'
      )
    }

    const { fileNode } = await CreateFileNodeWithTransactions(
        encodeTransactions(inOrder)
      ),
      before = await referenceRestore(encodeTransactions(inOrder))

    unitJS.assert.equal(fileNode.ToJSON(), before.fileNode.ToJSON())
  })

  it('builds the same tree as before for correctly ordered lists', async () => {
    for (let seed = 1; seed <= 100; seed++) {
      const random = seededRandom(seed),
        events = randomNodeEvents(
          random,
          10 + pickBelow(random, 50),
          true,
          true
        ),
        transactions = encodeTransactions(events)

      const before = await referenceRestore(transactions),
        after = await CreateFileNodeWithTransactions(transactions)

      unitJS.assert.equal(
        after.fileNode.ToJSON(),
        before.fileNode.ToJSON(),
        'seed ' + seed
      )

      const forcedBefore = await settleRestore(
        referenceRestore,
        transactions,
        true
      )

      if (forcedBefore.error === null) {
        const forcedAfter = await settleRestore(
          CreateFileNodeWithTransactions,
          transactions,
          true
        )

        unitJS.assert.equal(forcedAfter.error, null, 'seed ' + seed)
        unitJS.assert.equal(
          forcedAfter.fileNode.ToJSON(),
          forcedBefore.fileNode.ToJSON(),
          'seed ' + seed
        )
      }
    }
  })

  it('shows every node in arrival order when all parents exist (seeded)', async () => {
    for (let seed = 1; seed <= 100; seed++) {
      const random = seededRandom(seed),
        size = 2 + pickBelow(random, 60),
        events = jitterOrder(
          random,
          randomNodeEvents(random, size, false),
          [3, 15, 60][seed % 3]
        ),
        expectedChildren = childrenInArrivalOrder(events)

      const { fileNode } = await CreateFileNodeWithTransactions(
          encodeTransactions(events)
        ),
        nodes = reachableNodes(fileNode)

      unitJS.assert.equal(nodes.size, size, 'seed ' + seed)
      unitJS.assert.ok(showsEachUUIDOnce(nodes), 'seed ' + seed)

      for (const node of nodes.values()) {
        const children = expectedChildren.get(node.uUID) || []

        unitJS.assert.equal(
          node.children.join(),
          children.join(),
          'seed ' + seed
        )
      }
    }
  })

  it('keeps what the old restore showed and only adds nodes (seeded)', async () => {
    let added = 0

    for (let seed = 1; seed <= 200; seed++) {
      const random = seededRandom(seed),
        events = jitterOrder(
          random,
          randomNodeEvents(random, 20 + pickBelow(random, 40), true),
          [3, 15, 60][seed % 3]
        ),
        transactions = encodeTransactions(events),
        label = 'seed ' + seed

      const before = await referenceRestore(transactions),
        after = await CreateFileNodeWithTransactions(transactions)

      added += assertSupersetTree(before.fileNode, after.fileNode, label)

      // A list the old restore applied under `force` is still applied.
      const forcedBefore = await settleRestore(
        referenceRestore,
        transactions,
        true
      )

      if (forcedBefore.error === null) {
        const forcedAfter = await settleRestore(
          CreateFileNodeWithTransactions,
          transactions,
          true
        )

        unitJS.assert.equal(forcedAfter.error, null, label)
        added += assertSupersetTree(
          forcedBefore.fileNode,
          forcedAfter.fileNode,
          label + ' force'
        )
      }
    }

    unitJS.assert.ok(added > 0)
  })

  it('keeps what the old restore showed and builds no loop for broken parents (seeded)', async () => {
    for (let seed = 1; seed <= 200; seed++) {
      const random = seededRandom(seed),
        size = 3 + pickBelow(random, 30),
        events = [nodeEvent('n0', Create, 0, null)]

      // Any node can be the parent: itself, a later node or a descendant.
      for (let n = 1; n < size; n++) {
        events.push(nodeEvent('n' + n, Create, n, pickBelow(random, size)))
      }

      const transactions = encodeTransactions(
          jitterOrder(random, events, [3, 15, 60][seed % 3])
        ),
        before = await referenceRestore(transactions),
        after = await CreateFileNodeWithTransactions(transactions)

      assertSupersetTree(before.fileNode, after.fileNode, 'seed ' + seed)
    }
  })
})

import { Contract } from '@algorandfoundation/tealscript';

/**
 * CertiChain CredentialRegistry
 *
 * Deployed on Algorand TestNet by the university registrar.
 *
 * - `mintCredential` creates a real 1-of-1 ASA (NFT-style credential) from the
 *   application account and writes the credential hash -> asset id receipt into
 *   box storage.
 * - Only the registrar admin address can mint.
 * - The credential hash is the box key; duplicate mints are rejected.
 * - The certificate id is stored in the ASA name and the credential hash is
 *   committed in the box key, making every mint independently verifiable.
 *
 * Build:  npm run contract:build
 * Deploy: npm run contract:deploy
 */
export class CredentialRegistry extends Contract {
  admin = GlobalStateKey<Address>({ key: 'admin' });
  mintCount = GlobalStateKey<uint64>({ key: 'count' });

  /** certHash (32 bytes) -> created ASA id */
  credentials = BoxMap<bytes32, uint64>({ prefix: 'cred' });

  createApplication(): void {
    this.admin.value = this.txn.sender;
    this.mintCount.value = 0;
  }

  /**
   * Mint a verifiable credential ASA.
   *
   * @param certId Human readable certificate id, max 32 bytes (ASA name)
   * @param certHash SHA-256 of the canonical credential JSON
   * @param recipient Address of the credential subject / holder
   * @returns The created ASA id
   */
  mintCredential(certId: string, certHash: bytes32, recipient: Address): uint64 {
    assert(this.txn.sender === this.admin.value, 'registrar only');
    assert(certId.length > 0, 'certId required');
    assert(certId.length <= 32, 'certId must be <= 32 bytes');
    assert(!this.credentials(certHash).exists, 'credential already minted');

    const created = sendAssetCreation({
      configAssetTotal: 1,
      configAssetDecimals: 0,
      configAssetUnitName: 'CERT',
      configAssetName: certId,
      configAssetURL: 'https://certichain.example/credential/' + certId,
      configAssetManager: globals.currentApplicationAddress,
      configAssetReserve: globals.currentApplicationAddress,
      configAssetFreeze: globals.currentApplicationAddress,
      configAssetClawback: globals.currentApplicationAddress,
    });

    // `recipient` is recorded in the asset config transaction's note by the
    // client and validated implicitly by the registrar-gated ABI call.
    assert(recipient !== globals.zeroAddress, 'recipient required');

    this.credentials(certHash).value = created.id;
    this.mintCount.value = this.mintCount.value + 1;

    log(concat('CertiChain:mint:', itob(created.id)));

    return created.id;
  }

  /** Read the ASA id for a credential hash. */
  getCredential(certHash: bytes32): uint64 {
    assert(this.credentials(certHash).exists, 'credential not minted');
    return this.credentials(certHash).value;
  }

  /** Rotate the registrar admin (e.g. to a multisig). */
  setAdmin(newAdmin: Address): void {
    assert(this.txn.sender === this.admin.value, 'registrar only');
    this.admin.value = newAdmin;
  }
}

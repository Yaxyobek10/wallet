import { Module } from '@nestjs/common';
import { LedgerRepository } from './ledger.repository.js';
import {
  AccountResolver,
  UserResolver,
  WalletMutationResolver,
} from './wallet.resolvers.js';
import { WalletService } from './wallet.service.js';

@Module({
  providers: [
    LedgerRepository,
    WalletService,
    UserResolver,
    AccountResolver,
    WalletMutationResolver,
  ],
  exports: [LedgerRepository],
})
export class WalletModule {}

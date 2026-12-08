import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { AppResolver } from './app.resolver.js';
import { HealthController } from './health/health.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { LedgerRepository } from './wallet/ledger.repository.js';
import { GqlContext, WalletLoaders } from './wallet/wallet.loaders.js';
import { WalletModule } from './wallet/wallet.module.js';

@Module({
  imports: [
    PrismaModule,
    WalletModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [WalletModule],
      inject: [LedgerRepository],
      useFactory: (repo: LedgerRepository) => ({
        autoSchemaFile: true,
        sortSchema: true,
        playground: false,
        plugins: [ApolloServerPluginLandingPageLocalDefault()],
        // Fresh DataLoaders per request: batching within one query, no cache shared between requests.
        context: (): GqlContext => ({ loaders: new WalletLoaders(repo) }),
      }),
    }),
  ],
  controllers: [HealthController],
  providers: [AppResolver],
})
export class AppModule {}

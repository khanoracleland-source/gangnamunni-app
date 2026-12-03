import { Module } from '@nestjs/common';
import { PaymentFeesController } from './payment-fees.controller';
import { PaymentFeesService } from './payment-fees.service';
import { PaymentsController } from './payments.controller';
import { PaymentRefundService } from './payments.refund.service';
import { PaymentsService } from './payments.service';
import { SettlementController } from './settlement.controller';
import { SettlementMoveService } from './settlement.move.service';
import { SettlementService } from './settlement.service';
import { SettlementTransfersService } from './settlement.transfers.service';

@Module({ controllers: [PaymentsController, PaymentFeesController, SettlementController], providers: [PaymentsService, PaymentFeesService, PaymentRefundService, SettlementMoveService, SettlementService, SettlementTransfersService] })
export class PaymentsModule {}

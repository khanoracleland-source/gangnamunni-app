import { Module } from '@nestjs/common';
import { PointsModule } from '../points/points.module';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { BookingsWriteService } from './bookings.write.service';
import { BookingNotifyService } from './notify/booking-notify.service';
import { FcmClient } from './notify/fcm.client';

@Module({
  imports: [PointsModule],
  controllers: [BookingsController],
  providers: [BookingsService, BookingsWriteService, BookingNotifyService, FcmClient],
})
export class BookingsModule {}

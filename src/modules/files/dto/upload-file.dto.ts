import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsPositive } from 'class-validator';

export class UploadFileDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  chatId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  messageId?: number;
}

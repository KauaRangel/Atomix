import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PeopleService } from './people.service.js';

@ApiTags('people')
@Controller('people')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get(':id')
  @ApiOperation({ summary: 'Pessoa e títulos relacionados que estão na biblioteca' })
  person(@Param('id', ParseIntPipe) id: number) {
    return this.people.libraryPerson(id);
  }
}

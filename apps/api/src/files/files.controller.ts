import {
  Controller,
  Post,
  Get,
  Delete,
  Param,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  StreamableFile,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiTags, ApiBearerAuth, ApiOperation, ApiConsumes } from '@nestjs/swagger'
import { randomUUID } from 'crypto'
import { CurrentOrg } from '../auth/current-org.decorator'
import { StorageService, StoredFileMeta } from './storage.service'
import { Autenticado } from '../auth/acesso.decorators'
import { detectarTipoDoArquivo, TIPOS_ACEITOS } from './tipo-do-arquivo'

/** Forma mínima do arquivo do multer (memory storage) — evita depender de @types/multer. */
interface UploadedFileLike {
  originalname: string
  buffer: Buffer
  size: number
  mimetype: string
}

const MAX_BYTES = 25 * 1024 * 1024 // 25 MB

// Tipos que o navegador renderiza inline com segurança (preview de anexo). QUALQUER
// outro — em especial text/html, image/svg+xml, *xml — é servido como octet-stream,
// para um arquivo nunca executar script na origem do app. Desde S-39 o upload grava o
// tipo detectado pelo conteúdo; esta lista continua valendo para os anexos ANTIGOS,
// gravados com o tipo que o navegador declarou.
const SAFE_INLINE_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
])
export function tipoParaEntrega(mime: string): string {
  return SAFE_INLINE_TYPES.has((mime || '').toLowerCase().split(';')[0].trim())
    ? mime
    : 'application/octet-stream'
}

/** Isolamento multitenant + barreira contra path traversal. */
export function conferirChave(key: string, organizationId: string): void {
  if (key.includes('..') || key.includes('/') || key.includes('\\')) {
    throw new ForbiddenException('Arquivo inválido.')
  }
  if (!key.startsWith(`${organizationId}__`)) {
    throw new ForbiddenException('Arquivo de outra organização.')
  }
}

@ApiTags('files')
@ApiBearerAuth()
@Autenticado()
@Controller('files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Post()
  @ApiOperation({ summary: 'Faz upload de um arquivo (anexo)' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async upload(
    @UploadedFile() file: UploadedFileLike,
    @CurrentOrg() organizationId: string,
  ): Promise<StoredFileMeta> {
    if (!file) throw new BadRequestException('Escolha um arquivo para enviar.')
    // Tipo pelo CONTEÚDO, não pelo que o navegador declarou (S-39, S-39d).
    const tipo = detectarTipoDoArquivo(file.buffer, file.originalname || '')
    if (!tipo) throw new BadRequestException(`Tipo de arquivo não aceito. Envie ${TIPOS_ACEITOS}.`)
    const safeName = (file.originalname || 'arquivo').replace(/[^\w.-]+/g, '_').slice(0, 120)
    const key = `${organizationId}__${randomUUID()}__${safeName}`
    const meta: StoredFileMeta = {
      key,
      name: file.originalname || safeName,
      size: file.size,
      mimeType: tipo,
      uploadedAt: new Date().toISOString(),
    }
    await this.storage.save(key, file.buffer, meta)
    return meta
  }

  @Get(':key')
  @ApiOperation({ summary: 'Baixa um arquivo pela key' })
  async download(
    @Param('key') key: string,
    @CurrentOrg() organizationId: string,
  ): Promise<StreamableFile> {
    conferirChave(key, organizationId)
    let read: { buffer: Buffer; meta: StoredFileMeta }
    try {
      read = await this.storage.read(key)
    } catch {
      throw new NotFoundException('Arquivo não encontrado')
    }
    return new StreamableFile(read.buffer, {
      type: tipoParaEntrega(read.meta.mimeType),
      disposition: `attachment; filename="${encodeURIComponent(read.meta.name)}"`,
      length: read.meta.size,
    })
  }

  @Delete(':key')
  @ApiOperation({ summary: 'Remove um arquivo pela key' })
  async remove(
    @Param('key') key: string,
    @CurrentOrg() organizationId: string,
  ): Promise<{ ok: true }> {
    conferirChave(key, organizationId)
    await this.storage.delete(key)
    return { ok: true }
  }
}

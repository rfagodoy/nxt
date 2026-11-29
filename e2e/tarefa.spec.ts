import { test, expect } from '@playwright/test'
import { marca } from './ambiente'
import { bff } from './bff'

/* Workflow mínimo de uma atividade, criado e ativado pelo BFF: o desenho do workflow
   não é o assunto aqui — o assunto é a pessoa achar a tarefa na caixa e concluí-la. */
const BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d1" targetNamespace="http://nxt">
  <bpmn:process id="P1" isExecutable="true">
    <bpmn:startEvent id="start" name="Início"><bpmn:outgoing>e1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:userTask id="a1" name="Conferir"><bpmn:incoming>e1</bpmn:incoming><bpmn:outgoing>e2</bpmn:outgoing></bpmn:userTask>
    <bpmn:endEvent id="end" name="Fim"><bpmn:incoming>e2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="e1" sourceRef="start" targetRef="a1" />
    <bpmn:sequenceFlow id="e2" sourceRef="a1" targetRef="end" />
  </bpmn:process>
</bpmn:definitions>`

test('executa uma tarefa da caixa até o processo concluir', async ({ page }) => {
  const nome = marca('WF')
  const papel = await bff<{ id: string }>(page, 'POST', '/workflow-roles', {
    name: `${nome} papel`,
  })
  const wf = await bff<{ id: string }>(page, 'POST', '/processes', {
    name: nome,
    kind: 'CONTRATO',
    bpmnXml: BPMN,
    formSchema: {
      steps: [
        {
          stepId: 'a1',
          stepName: 'Conferir',
          stepType: 'userTask',
          slaBusinessDays: 1,
          fields: [],
          executor: { papelId: papel.id, entityType: 'ORG', mode: 'FIXA' },
        },
      ],
    },
  })
  await bff(page, 'PATCH', `/processes/${wf.id}/activate`)
  const { instance } = await bff<{ instance: { id: string } }>(page, 'POST', '/instances', {
    processDefinitionId: wf.id,
  })

  await page.goto('/tarefas')
  await page
    .getByRole('button', { name: new RegExp(nome) })
    .first()
    .click()
  await expect(page.getByRole('heading', { name: 'Conferir' })).toBeVisible()
  await page.getByRole('button', { name: 'Concluir tarefa' }).click()

  await expect
    .poll(
      async () => {
        const r = await bff<{ status?: string; instance?: { status: string } }>(
          page,
          'GET',
          `/instances/${instance.id}`,
        )
        return r.instance?.status ?? r.status
      },
      { timeout: 15_000 },
    )
    .toBe('COMPLETED')
  await page.goto('/tarefas')
  await expect(page.getByRole('button', { name: new RegExp(nome) })).toHaveCount(0)
})

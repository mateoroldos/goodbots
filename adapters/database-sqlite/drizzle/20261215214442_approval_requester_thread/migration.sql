-- An agent's approval names the thread its turn is in. Rebuilt whole, in the key order goodbots writes, as approvals
-- match their requester by its JSON text.
UPDATE `approval`
SET `requester` = json_object(
  '_tag', 'Agent',
  'agentId', json_extract(`requester`, '$.agentId'),
  'threadId', (SELECT `thread_id` FROM `turn` WHERE `turn`.`id` = json_extract(`approval`.`requester`, '$.turnId')),
  'turnId', json_extract(`requester`, '$.turnId')
)
WHERE json_extract(`requester`, '$._tag') = 'Agent'
  AND json_extract(`requester`, '$.threadId') IS NULL;

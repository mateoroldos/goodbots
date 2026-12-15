-- A failed turn says why in our own words, not by the name of the error that failed it.
UPDATE `turn` SET `failure` = CASE `failure`
  WHEN 'AuthenticationError' THEN 'signedOut'
  WHEN 'RateLimitError' THEN 'limited'
  WHEN 'QuotaExhaustedError' THEN 'limited'
  WHEN 'InternalProviderError' THEN 'unreachable'
  WHEN 'NetworkError' THEN 'unreachable'
  WHEN 'Threads.EmptyReply' THEN 'emptyReply'
  WHEN 'AgentNotFound' THEN 'agentMissing'
  WHEN 'ModelNotFound' THEN 'modelUnknown'
  WHEN 'Defect' THEN 'bug'
  WHEN 'ThreadNotFound' THEN 'bug'
  ELSE 'refused'
END
WHERE `failure` IS NOT NULL;

# The tick, started by EventBridge Scheduler: every tick_minutes the
# function sends the mail that is due and starts the next collection of the
# queue.
locals {
  schedules = {
    tick = {
      description = "Sends the mail that is due and starts the next collection of the queue."
      expression  = "rate(${var.tick_minutes} minutes)"
      timezone    = "UTC"
      arn         = aws_lambda_function.app.arn
      input       = { action = "tick" }
    }
  }
}

# One schedule group per stack: the deploy role of the demo may touch only
# schedules in groups named with its prefix.
resource "aws_scheduler_schedule_group" "main" {
  count = length(local.schedules) > 0 ? 1 : 0

  name = local.name
}

data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }
  }
}

# The role the schedules start the functions with; it may start only them.
resource "aws_iam_role" "scheduler" {
  count = length(local.schedules) > 0 ? 1 : 0

  name               = "${local.name}-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

resource "aws_iam_role_policy" "scheduler" {
  count = length(local.schedules) > 0 ? 1 : 0

  name = "${local.name}-scheduler"
  role = aws_iam_role.scheduler[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = distinct([for schedule in values(local.schedules) : schedule.arn])
    }]
  })
}

resource "aws_scheduler_schedule" "main" {
  #checkov:skip=CKV_AWS_297:The schedules hold no data, only the action to run; the AWS owned key is enough.
  for_each = local.schedules

  name        = "${local.name}-${each.key}"
  group_name  = aws_scheduler_schedule_group.main[0].name
  description = each.value.description

  schedule_expression          = each.value.expression
  schedule_expression_timezone = each.value.timezone

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = each.value.arn
    role_arn = aws_iam_role.scheduler[0].arn
    input    = jsonencode(each.value.input)

    # Retries of the delivery only, when Lambda throttles or is not
    # reachable: the function has not run then. A failed run is not retried
    # (aws_lambda_function_event_invoke_config).
    retry_policy {
      maximum_event_age_in_seconds = 300
      maximum_retry_attempts       = 2
    }
  }
}

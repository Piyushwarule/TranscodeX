############################################
# Terraform: ECS Microservices Deployment
# Simplified version for CAB432 Student Account
############################################

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

variable "region" { default = "ap-southeast-2" }

provider "aws" {
  region  = var.region
  profile = "vaishnavi"
}

############################################
# ECS: Task Definitions + Services Only
############################################

# Use existing ECS cluster (created manually)
data "aws_ecs_cluster" "a3_cluster" {
  cluster_name = "a3-group22"
}

############################################
# API Service Task
############################################
resource "aws_ecs_task_definition" "api_task" {
  family                   = "a3-api-service"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512

  container_definitions = jsonencode([
    {
      name         = "api-container",
      image        = "901444280953.dkr.ecr.ap-southeast-2.amazonaws.com/a3-22-api-service:latest",
      portMappings = [{ containerPort = 3000 }],
      environment = [
        { name = "AWS_REGION", value = "ap-southeast-2" },
        { name = "SSM_PREFIX", value = "/n11838817/app" }
      ],
      logConfiguration = {
        logDriver = "awslogs",
        options = {
          awslogs-group         = "/ecs/a3-api-service",
          awslogs-region        = "ap-southeast-2",
          awslogs-stream-prefix = "ecs"
        }
      }
    }
  ])
}

############################################
# Worker Service Task
############################################
resource "aws_ecs_task_definition" "worker_task" {
  family                   = "a3-worker-service"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024

  container_definitions = jsonencode([
    {
      name    = "worker-container",
      image   = "901444280953.dkr.ecr.ap-southeast-2.amazonaws.com/a3-22-worker-service:latest",
      command = ["node", "scripts/worker.js"],
      environment = [
        { name = "AWS_REGION", value = "ap-southeast-2" },
        { name = "SSM_PREFIX", value = "/n11838817/app" }
      ],
      logConfiguration = {
        logDriver = "awslogs",
        options = {
          awslogs-group         = "/ecs/a3-worker-service",
          awslogs-region        = "ap-southeast-2",
          awslogs-stream-prefix = "ecs"
        }
      }
    }
  ])
}

############################################
# ECS Services (use existing cluster)
############################################
resource "aws_ecs_service" "api_service" {
  name            = "a3-api-service"
  cluster         = data.aws_ecs_cluster.a3_cluster.arn
  task_definition = aws_ecs_task_definition.api_task.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = ["subnet-075811427d5564cf9", "subnet-05a3b8177138c8b14"]
    assign_public_ip = true
  }
}

resource "aws_ecs_service" "worker_service" {
  name            = "a3-worker-service"
  cluster         = data.aws_ecs_cluster.a3_cluster.arn
  task_definition = aws_ecs_task_definition.worker_task.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = ["subnet-075811427d5564cf9", "subnet-05a3b8177138c8b14"]
    assign_public_ip = false
  }
}
